import express from "express";
import crypto from "crypto";
import {BUILDINGS, START_MONEY} from "../shared/balancing.js";
import {generateCity} from "../shared/citygen.js";
import {accrue, cityRates} from "../shared/economy.js";
import {buildRoutes} from "./build.js";
import {lineRoutes} from "./lines.js";
import {vehicleWithDesign} from "./designs.js";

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
        objects: db.prepare("SELECT * FROM objects WHERE city_id = ? ORDER BY id").all(cityId),
        lines: db
            .prepare("SELECT * FROM lines WHERE city_id = ? ORDER BY id")
            .all(cityId)
            .map((line) => ({...line, stops: JSON.parse(line.stops), timetable: JSON.parse(line.timetable ?? "null")})),
        vehicles: db
            .prepare("SELECT * FROM vehicles WHERE city_id = ? ORDER BY id")
            .all(cityId)
            .map((row) => vehicleWithDesign(db, row)),
    };
}

/**
 * Books income minus upkeep since the last time and returns the new money.
 */
export function settleMoney(db, cityId) {
    const city = db.prepare("SELECT money, last_tick FROM cities WHERE id = ?").get(cityId);
    const {objects, vehicles, lines} = cityContent(db, cityId);
    const now = Date.now();
    const money = accrue(city.money, city.last_tick, now, cityRates(objects, vehicles, lines));
    db.prepare("UPDATE cities SET money = ?, last_tick = ? WHERE id = ?").run(money, now, cityId);
    return money;
}

/**
 * Loads the city of a user with everything the client needs, or null if the user has no city yet.
 */
export function loadCity(db, userId) {
    const city = db.prepare("SELECT * FROM cities WHERE user_id = ?").get(userId);
    if (city == null) return null;
    const money = settleMoney(db, city.id);
    const content = cityContent(db, city.id);
    return {
        id: city.id,
        lat: city.lat,
        lon: city.lon,
        seed: city.seed,
        heights: JSON.parse(city.heights),
        water: JSON.parse(city.water ?? "null"),
        money,
        rates: cityRates(content.objects, content.vehicles, content.lines),
        ...content,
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
                    "INSERT INTO cities (user_id, lat, lon, seed, heights, water, money, last_tick, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
