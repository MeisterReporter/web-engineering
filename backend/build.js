import express from "express";
import {BUILDINGS, DEMOLISH_REFUND, UNDO_SECONDS} from "../shared/balancing.js";
import {buildCost, cityStats, unlockConditions, unmetConditions, upgradeCost} from "../shared/buildings.js";
import {checkPlacement, Occupancy} from "../shared/grid.js";
import {cityRates} from "../shared/economy.js";
import {cityContent} from "./city.js";

/**
 * Routes for building, demolishing, upgrading and undo. Everything is checked again on the server
 * with the shared modules, the client is not trusted.
 */
export function buildRoutes({db, prepareCity}) {
    const router = express.Router();

    const objectsOf = (cityId) => db.prepare("SELECT * FROM objects WHERE city_id = ? ORDER BY id").all(cityId);
    const vehiclesOf = (cityId) => db.prepare("SELECT * FROM vehicles WHERE city_id = ?").all(cityId);
    const setMoney = (city, money, action) => {
        db.prepare("UPDATE cities SET money = ?, last_action = ? WHERE id = ?").run(
            money,
            action == null ? null : JSON.stringify({...action, at: Date.now()}),
            city.id,
        );
    };
    const answer = (response, city, status = 200) => {
        const row = db.prepare("SELECT money FROM cities WHERE id = ?").get(city.id);
        const content = cityContent(db, city.id);
        response
            .status(status)
            .json({money: row.money, rates: cityRates(content.objects, content.vehicles, content.lines), ...content});
    };

    router.post("/objects", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const {type} = request.body ?? {};
        const x = Number(request.body?.x);
        const y = Number(request.body?.y);
        const rot = Number(request.body?.rot ?? 0);
        if (BUILDINGS[type] == null || ![x, y, rot].every(Number.isInteger) || rot < 0 || rot > 3) {
            response.status(400).json({error: "invalid_request"});
            return;
        }

        const objects = objectsOf(city.id);
        const stats = cityStats(objects, vehiclesOf(city.id));
        if (unmetConditions(unlockConditions(type), stats, city.money).length > 0) {
            response.status(403).json({error: "locked"});
            return;
        }
        const placement = checkPlacement({
            field: city,
            occupancy: new Occupancy(objects),
            type,
            x,
            y,
            rot,
        });
        if (placement.error != null) {
            response.status(409).json({error: placement.error});
            return;
        }
        const cost = buildCost(type, placement.bridges);
        if (city.money < cost) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }

        const info = db
            .prepare("INSERT INTO objects (city_id, type, x, y, rot, level, spent) VALUES (?, ?, ?, ?, ?, 1, ?)")
            .run(city.id, type, x, y, rot, cost);
        setMoney(city, city.money - cost, {kind: "build", id: Number(info.lastInsertRowid), amount: cost});
        answer(response, city, 201);
    });

    const findObject = (request, response, city) => {
        const object = db
            .prepare("SELECT * FROM objects WHERE id = ? AND city_id = ?")
            .get(Number(request.params.id), city.id);
        if (object == null) {
            response.status(404).json({error: "not_found"});
        }
        return object;
    };

    router.delete("/objects/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const object = findObject(request, response, city);
        if (object == null) return;
        const lines = db.prepare("SELECT stops FROM lines WHERE city_id = ?").pluck().all(city.id);
        if (lines.some((stops) => JSON.parse(stops).includes(object.id))) {
            response.status(409).json({error: "station_in_use"});
            return;
        }

        const refund = object.spent * DEMOLISH_REFUND;
        db.prepare("DELETE FROM objects WHERE id = ?").run(object.id);
        setMoney(city, city.money + refund, {kind: "demolish", object, amount: refund});
        answer(response, city);
    });

    router.post("/objects/:id/upgrade", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const object = findObject(request, response, city);
        if (object == null) return;

        if (object.level >= BUILDINGS[object.type].maxLevel) {
            response.status(409).json({error: "max_level"});
            return;
        }
        const stats = cityStats(objectsOf(city.id), vehiclesOf(city.id));
        if (unmetConditions(unlockConditions(object.type, object.level + 1), stats, city.money).length > 0) {
            response.status(403).json({error: "locked"});
            return;
        }
        const cost = upgradeCost(object.type, object.level);
        if (city.money < cost) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }

        db.prepare("UPDATE objects SET level = level + 1, spent = spent + ? WHERE id = ?").run(cost, object.id);
        setMoney(city, city.money - cost, {kind: "upgrade", id: object.id, amount: cost});
        answer(response, city);
    });

    router.post("/undo", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const action = city.last_action == null ? null : JSON.parse(city.last_action);
        if (action == null || Date.now() - action.at > UNDO_SECONDS * 1000) {
            response.status(409).json({error: "nothing_to_undo"});
            return;
        }

        db.transaction(() => {
            if (action.kind === "build") {
                db.prepare("DELETE FROM objects WHERE id = ?").run(action.id);
                setMoney(city, city.money + action.amount, null);
            } else if (action.kind === "upgrade") {
                db.prepare("UPDATE objects SET level = level - 1, spent = spent - ? WHERE id = ?").run(
                    action.amount,
                    action.id,
                );
                setMoney(city, city.money + action.amount, null);
            } else if (action.kind === "demolish") {
                const o = action.object;
                db.prepare(
                    "INSERT INTO objects (id, city_id, type, x, y, rot, level, spent, generated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                ).run(o.id, o.city_id, o.type, o.x, o.y, o.rot, o.level, o.spent, o.generated);
                // the refund could be spent already in theory, money can't go below 0 anyway
                setMoney(city, Math.max(city.money - action.amount, 0), null);
            }
        })();
        answer(response, city);
    });

    return router;
}
