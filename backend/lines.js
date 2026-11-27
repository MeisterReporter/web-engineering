import express from "express";
import {VEHICLE_REFUND, VEHICLES} from "../shared/balancing.js";
import {cityRates} from "../shared/economy.js";
import {freeDepotSlots, planLine} from "../shared/lines.js";
import {cityContent} from "./city.js";

/**
 * Routes for lines and their vehicles.
 */
export function lineRoutes({db, prepareCity}) {
    const router = express.Router();

    const answer = (response, cityId, status = 200) => {
        const money = db.prepare("SELECT money FROM cities WHERE id = ?").pluck().get(cityId);
        const content = cityContent(db, cityId);
        response.status(status).json({money, rates: cityRates(content.objects, content.vehicles), ...content});
    };

    router.post("/lines", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const {type, stops} = request.body ?? {};
        const {objects} = cityContent(db, city.id);
        const {error} = planLine(objects, type, stops);
        if (error != null) {
            response.status(error === "invalid_request" ? 400 : 409).json({error});
            return;
        }
        db.prepare("INSERT INTO lines (city_id, type, stops) VALUES (?, ?, ?)").run(
            city.id,
            type,
            JSON.stringify(stops),
        );
        answer(response, city.id, 201);
    });

    const findLine = (request, response, city) => {
        const line = db
            .prepare("SELECT * FROM lines WHERE id = ? AND city_id = ?")
            .get(Number(request.params.id), city.id);
        if (line == null) response.status(404).json({error: "not_found"});
        return line;
    };

    router.delete("/lines/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const line = findLine(request, response, city);
        if (line == null) return;
        const refund = db.prepare("SELECT SUM(cost) FROM vehicles WHERE line_id = ?").pluck().get(line.id) ?? 0;
        db.prepare("DELETE FROM lines WHERE id = ?").run(line.id);
        db.prepare("UPDATE cities SET money = money + ? WHERE id = ?").run(refund * VEHICLE_REFUND, city.id);
        answer(response, city.id);
    });

    router.post("/lines/:id/vehicles", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const line = findLine(request, response, city);
        if (line == null) return;
        const {objects, vehicles} = cityContent(db, city.id);
        if (freeDepotSlots(objects, vehicles, line.type) <= 0) {
            response.status(409).json({error: "no_depot_space"});
            return;
        }
        const cost = VEHICLES[line.type].cost;
        if (city.money < cost) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        db.prepare("INSERT INTO vehicles (city_id, line_id, type, cost) VALUES (?, ?, ?, ?)").run(
            city.id,
            line.id,
            line.type,
            cost,
        );
        db.prepare("UPDATE cities SET money = money - ? WHERE id = ?").run(cost, city.id);
        answer(response, city.id, 201);
    });

    router.delete("/vehicles/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const vehicle = db
            .prepare("SELECT * FROM vehicles WHERE id = ? AND city_id = ?")
            .get(Number(request.params.id), city.id);
        if (vehicle == null) {
            response.status(404).json({error: "not_found"});
            return;
        }
        db.prepare("DELETE FROM vehicles WHERE id = ?").run(vehicle.id);
        db.prepare("UPDATE cities SET money = money + ? WHERE id = ?").run(vehicle.cost * VEHICLE_REFUND, city.id);
        answer(response, city.id);
    });

    return router;
}
