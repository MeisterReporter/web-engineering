import express from "express";
import crypto from "crypto";
import {BUILDINGS, GRID_SIZE, MAX_OFFLINE_HOURS, START_MONEY, START_YEAR} from "../shared/balancing.js";
import {generateCity, townHallSpot} from "../shared/citygen.js";
import {accrue, cityRates} from "../shared/economy.js";
import {gameYear} from "../shared/era.js";
import {activeEffects} from "../shared/events.js";
import {buildRoutes} from "./build.js";
import {lineRoutes} from "./lines.js";
import {vehicleWithDesign} from "./designs.js";
import {checkQuests, currentEffects, eventRoutes, eventsSince, recentEvents, rollEvents} from "./events.js";
import {labRoutes} from "./lab.js";
import {cityStaff, ensureStaff, staffRoutes} from "./staff.js";
import {politicsRoutes} from "./politics.js";
import {cityOrders, deliverOrders} from "./orders.js";

function parseLocation(body) {
    const lat = Number(body?.lat);
    const lon = Number(body?.lon);
    // Web mercator tiles stop at ~85°
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) {
        return null;
    }
    return {lat, lon};
}

/**
 * Objects, lines and vehicles of a city.
 */
export function cityContent(db, cityId) {
    return {
        objects: db
            .prepare("SELECT * FROM objects WHERE city_id = ? ORDER BY id")
            .all(cityId)
            .map((object) => ({...object, settings: JSON.parse(object.settings ?? "null")})),
        lines: db
            .prepare("SELECT * FROM lines WHERE city_id = ? ORDER BY id")
            .all(cityId)
            .map((line) => ({...line, stops: JSON.parse(line.stops), timetable: JSON.parse(line.timetable ?? "null")})),
        vehicles: db
            .prepare("SELECT * FROM vehicles WHERE city_id = ? ORDER BY id")
            .all(cityId)
            .map((row) => vehicleWithDesign(db, row)),
        staff: cityStaff(db, cityId),
        policy: JSON.parse(db.prepare("SELECT policy FROM cities WHERE id = ?").pluck().get(cityId)),
    };
}

/**
 * Books income minus upkeep since the last time and returns the new money. Events change the rates while
 * they run, so the time is split where an event starts or ends. New events are rolled before, ordered
 * vehicles that are ready are delivered and quests are checked after.
 */
/**
 * Cities from before there was a town hall get theirs, in the middle of the houses the city came with.
 */
function ensureTownHall(db, city) {
    if (db.prepare("SELECT 1 FROM objects WHERE city_id = ? AND type = 'town_hall'").get(city.id) != null) return;
    const objects = db.prepare("SELECT * FROM objects WHERE city_id = ?").all(city.id);
    const generated = objects.filter((o) => o.generated === 1);
    const center =
        generated.length === 0
            ? {x: GRID_SIZE / 2, y: GRID_SIZE / 2}
            : {
                  x: generated.reduce((sum, o) => sum + o.x, 0) / generated.length,
                  y: generated.reduce((sum, o) => sum + o.y, 0) / generated.length,
              };
    const field = {heights: JSON.parse(city.heights), water: JSON.parse(city.water ?? "null")};
    const spot = townHallSpot(field, objects, center);
    if (spot == null) return;
    db.prepare(
        "INSERT INTO objects (city_id, type, x, y, rot, level, spent, generated) VALUES (?, ?, ?, ?, ?, 1, 0, 1)",
    ).run(city.id, spot.type, spot.x, spot.y, spot.rot);
}

export function settleMoney(db, cityId) {
    const now = Date.now();
    const city = db.prepare("SELECT * FROM cities WHERE id = ?").get(cityId);
    ensureStaff(db, city);
    ensureTownHall(db, city);
    const content = cityContent(db, cityId);
    rollEvents(db, city, content, now);

    const {money: before, last_tick: since} = db
        .prepare("SELECT money, last_tick FROM cities WHERE id = ?")
        .get(cityId);
    const from = Math.max(since, now - MAX_OFFLINE_HOURS * 3600 * 1000);
    const events = eventsSince(db, cityId, from);
    const changes = events.flatMap((e) => [e.starts_at, e.ends_at]).filter((time) => time > from && time < now);
    const times = [...new Set([from, ...changes, now])].sort((a, b) => a - b);
    let money = before;
    for (let i = 0; i + 1 < times.length; i++) {
        const context = {year: gameYear(city.created_at, times[i]), effects: activeEffects(events, times[i])};
        money = accrue(
            money,
            times[i],
            times[i + 1],
            cityRates(content.objects, content.vehicles, content.lines, {
                ...context,
                staff: content.staff,
                policy: content.policy,
            }),
        );
    }
    db.prepare("UPDATE cities SET money = ?, last_tick = ? WHERE id = ?").run(money, now, cityId);
    // vehicles that arrived are paid now, for this city and the companies that wait for their money
    deliverOrders(db, now);
    checkQuests(db, city, content, now);
    return db.prepare("SELECT money FROM cities WHERE id = ?").pluck().get(cityId);
}

/**
 * Everything that changes while playing: money, rates, year, running effects, events and the content.
 */
export function cityAnswer(db, cityId) {
    const city = db.prepare("SELECT money, created_at, policy FROM cities WHERE id = ?").get(cityId);
    const content = cityContent(db, cityId);
    const now = Date.now();
    const year = gameYear(city.created_at, now);
    const effects = currentEffects(db, cityId, now);
    return {
        money: city.money,
        founded: city.created_at,
        year,
        effects,
        events: recentEvents(db, cityId),
        policy: JSON.parse(city.policy),
        ...cityOrders(db, cityId),
        rates: cityRates(content.objects, content.vehicles, content.lines, {
            year,
            effects,
            staff: content.staff,
            policy: content.policy,
        }),
        ...content,
    };
}

/**
 * Loads the city of a user with everything the client needs, or null if the user has no city yet.
 */
export function loadCity(db, userId) {
    const city = db.prepare("SELECT * FROM cities WHERE user_id = ?").get(userId);
    if (city == null) return null;
    settleMoney(db, city.id);
    return {
        id: city.id,
        lat: city.lat,
        lon: city.lon,
        seed: city.seed,
        heights: JSON.parse(city.heights),
        water: JSON.parse(city.water ?? "null"),
        ...cityAnswer(db, city.id),
    };
}

/**
 * Loads the city row of the logged in user for an action. Answers with 404 and returns null if there is none.
 */
function cityPreparer(db) {
    return (request, response) => {
        const city = db.prepare("SELECT * FROM cities WHERE user_id = ?").get(request.user.id);
        if (city == null) {
            response.status(404).json({error: "no_city"});
            return null;
        }
        city.heights = JSON.parse(city.heights);
        city.water = JSON.parse(city.water ?? "null");
        city.money = settleMoney(db, city.id);
        return city;
    };
}

/**
 * Routes for creating, loading and restarting the own city.
 */
export function cityRoutes({db, tiles}) {
    const router = express.Router();
    const prepareCity = cityPreparer(db);

    router.use(buildRoutes({db, prepareCity}));
    router.use(lineRoutes({db, prepareCity}));
    router.use(eventRoutes({db, prepareCity}));
    router.use(labRoutes({db, prepareCity}));
    router.use(staffRoutes({db, prepareCity}));
    router.use(politicsRoutes({db, prepareCity}));

    router.get("/", (request, response) => {
        const city = loadCity(db, request.user.id);
        if (city == null) {
            response.status(404).json({error: "no_city"});
            return;
        }
        response.json(city);
    });

    const createCity = async (userId, location) => {
        const heights = await tiles.field(location.lat, location.lon);
        let water = null;
        try {
            water = await tiles.water(location.lat, location.lon);
        } catch (e) {
            // without the map only the sea is water, the city still works
            console.warn("createCity: no water map, " + e.message);
        }
        const seed = crypto.randomInt(0, 2 ** 31);
        const objects = generateCity({heights, water}, seed);
        db.transaction(() => {
            db.prepare("DELETE FROM cities WHERE user_id = ?").run(userId);
            const info = db
                .prepare(
                    "INSERT INTO cities (user_id, lat, lon, seed, heights, water, money, last_tick, created_at, tech_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .run(
                    userId,
                    location.lat,
                    location.lon,
                    seed,
                    JSON.stringify(heights),
                    JSON.stringify(water),
                    START_MONEY,
                    Date.now(),
                    Date.now(),
                    START_YEAR,
                );
            const insert = db.prepare(
                "INSERT INTO objects (city_id, type, x, y, rot, level, spent, generated) VALUES (?, ?, ?, ?, ?, 1, ?, 1)",
            );
            for (const object of objects) {
                insert.run(
                    info.lastInsertRowid,
                    object.type,
                    object.x,
                    object.y,
                    object.rot,
                    BUILDINGS[object.type].cost,
                );
            }
        })();
    };

    router.post("/", async (request, response) => {
        const location = parseLocation(request.body);
        if (location == null) {
            response.status(400).json({error: "invalid_location"});
            return;
        }
        if (db.prepare("SELECT 1 FROM cities WHERE user_id = ?").get(request.user.id)) {
            response.status(409).json({error: "city_exists"});
            return;
        }
        await createCity(request.user.id, location);
        response.status(201).json(loadCity(db, request.user.id));
    });

    // Changing the land means starting over, rating and stats stay with the user.
    router.post("/restart", async (request, response) => {
        const location = parseLocation(request.body);
        if (location == null) {
            response.status(400).json({error: "invalid_location"});
            return;
        }
        await createCity(request.user.id, location);
        response.json(loadCity(db, request.user.id));
    });

    return router;
}

/**
 * Proxy for the terrarium tiles, so the browser gets them from our cache.
 */
export function terrainRoutes({tiles}) {
    const router = express.Router();

    router.get("/tiles/:z/:x/:y.png", async (request, response) => {
        const [z, x, y] = [request.params.z, request.params.x, request.params.y].map(Number);
        if (![z, x, y].every(Number.isInteger) || z < 0 || z > 15 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
            response.status(400).json({error: "invalid_tile"});
            return;
        }
        try {
            response
                .type("png")
                .set("Cache-Control", "public, max-age=604800")
                .send(await tiles.png(z, x, y));
        } catch (e) {
            console.error("terrainRoutes: " + e.message);
            response.status(502).json({error: "tile_unavailable"});
        }
    });

    return router;
}
