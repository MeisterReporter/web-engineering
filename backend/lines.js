import express from "express";
import {VEHICLE_REFUND, VEHICLES} from "../shared/balancing.js";
import {freeDepotSlots, planLine} from "../shared/lines.js";
import {checkTimetable} from "../shared/timetable.js";
import {effectFactor} from "../shared/effects.js";
import {checkEnergy} from "../shared/energy.js";
import {PowerGrid} from "../shared/powergrid.js";
import {unitCost} from "../shared/research.js";
import {deliveryAt, labReadyAt} from "./orders.js";
import {gameYear} from "../shared/era.js";
import {clampCars, defaultColors, designAvailable, designDrive, vehiclePrice} from "../shared/vehicles.js";
import {cityAnswer, cityContent} from "./city.js";
import {findDesign} from "./designs.js";
import {currentEffects} from "./events.js";

const COLOR = /^#[0-9a-f]{6}$/i;

/** A line row with its stops as array, like the shared code wants it. */
function parseLine(line) {
    return {...line, stops: JSON.parse(line.stops)};
}

function checkColors(colors) {
    return Array.isArray(colors) && colors.length === 3 && colors.every((c) => typeof c === "string" && COLOR.test(c));
}

/**
 * Routes for lines and their vehicles.
 */
export function lineRoutes({db, prepareCity}) {
    const router = express.Router();

    const answer = (response, cityId, status = 200) => {
        response.status(status).json(cityAnswer(db, cityId));
    };
    // subsidies of events make some vehicles cheaper
    const priceFactor = (city, design) =>
        effectFactor(currentEffects(db, city.id, Date.now()), "vehiclePrice", {
            type: design.type,
            drive: designDrive(design),
        });
    const pay = (cityId, amount) => {
        db.prepare("UPDATE cities SET money = money - ? WHERE id = ?").run(amount, cityId);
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

    router.patch("/lines/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const line = findLine(request, response, city);
        if (line == null) return;
        const {timetable, price, stops} = request.body ?? {};
        if (stops !== undefined) {
            const {objects} = cityContent(db, city.id);
            const {error} = planLine(objects, line.type, stops);
            if (error != null) {
                response.status(error === "invalid_request" ? 400 : 409).json({error});
                return;
            }
            db.prepare("UPDATE lines SET stops = ? WHERE id = ?").run(JSON.stringify(stops), line.id);
        }
        if (timetable !== undefined) {
            const error = checkTimetable(timetable);
            if (error != null) {
                response.status(400).json({error});
                return;
            }
            db.prepare("UPDATE lines SET timetable = ? WHERE id = ?").run(JSON.stringify(timetable), line.id);
        }
        if (price !== undefined) {
            const {min, max} = VEHICLES[line.type].ticketPrice;
            if (typeof price !== "number" || !(price >= min && price <= max)) {
                response.status(400).json({error: "invalid_price"});
                return;
            }
            db.prepare("UPDATE lines SET price = ? WHERE id = ?").run(Math.round(price * 100) / 100, line.id);
        }
        answer(response, city.id);
    });

    router.delete("/lines/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const line = findLine(request, response, city);
        if (line == null) return;
        // the vehicles wait in the depot for another line
        db.prepare("DELETE FROM lines WHERE id = ?").run(line.id);
        answer(response, city.id);
    });

    router.post("/lines/:id/vehicles", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const line = findLine(request, response, city);
        if (line == null) return;
        const body = request.body ?? {};
        const design = findDesign(db, body.design ?? `catalog:${VEHICLES[line.type].defaultDesign}`, request.user.id);
        if (design == null || design.type !== line.type) {
            response.status(400).json({error: "invalid_design"});
            return;
        }
        if (!designAvailable(design, gameYear(city.created_at, Date.now()))) {
            response.status(409).json({error: "design_unavailable"});
            return;
        }
        if (body.colors !== undefined && !checkColors(body.colors)) {
            response.status(400).json({error: "invalid_colors"});
            return;
        }
        const {objects, vehicles} = cityContent(db, city.id);
        const open = db.prepare("SELECT * FROM orders WHERE city_id = ?").all(city.id);
        // ordered vehicles need their place in the depot too
        if (freeDepotSlots(objects, vehicles, line.type) - open.filter((o) => o.type === line.type).length <= 0) {
            response.status(409).json({error: "no_depot_space"});
            return;
        }
        const cars = clampCars(design, body.cars);
        const grid = new PowerGrid(objects);
        const energyError =
            grid.problem(objects, parseLine(line), design) ?? checkEnergy(objects, vehicles, {design, cars}, grid);
        if (energyError != null) {
            response.status(409).json({error: energyError});
            return;
        }
        // own designs of the lab cost what building them costs, less with every one. Designs of other
        // companies cost their price, the vehicles of the manufacturers the list price.
        const now = Date.now();
        const carShare = vehiclePrice(design, cars) / design.price;
        const ownDesign = design.maker === request.user.id;
        const buildCost = design.maker == null ? 0 : Math.round(unitCost(design, design.produced) * carShare);
        const price = ownDesign
            ? buildCost
            : design.maker != null
              ? Math.round(design.marketPrice * carShare)
              : Math.round(vehiclePrice(design, cars) * priceFactor(city, design));
        // it is paid on delivery, but the money for all orders has to be there now
        const ordered = open.reduce((sum, o) => sum + o.price, 0);
        if (city.money < price + ordered) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        const readyAt =
            design.maker == null ? deliveryAt(line.type, cars, now) : labReadyAt(db, design.maker, design, now);
        if (readyAt == null) {
            response.status(409).json({error: "maker_no_lab"});
            return;
        }
        db.prepare(
            "INSERT INTO orders (city_id, line_id, design, type, cars, colors, show_logo, price, maker_id, cost, ordered_at, ready_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ).run(
            city.id,
            line.id,
            design.id,
            line.type,
            cars,
            JSON.stringify(body.colors ?? defaultColors(design)),
            body.showLogo === false ? 0 : 1,
            price,
            design.maker,
            buildCost,
            now,
            readyAt,
        );
        if (design.maker != null) {
            db.prepare("UPDATE designs SET produced = produced + 1 WHERE id = ?").run(Number(design.id.slice(7)));
        }
        answer(response, city.id, 201);
    });

    const findVehicle = (request, response, city) => {
        const vehicle = db
            .prepare("SELECT * FROM vehicles WHERE id = ? AND city_id = ?")
            .get(Number(request.params.id), city.id);
        if (vehicle == null) response.status(404).json({error: "not_found"});
        return vehicle;
    };

    // colors, logo, the number of cars (more cars cost money, fewer are sold like vehicles) and the line,
    // line null puts the vehicle into the depot
    router.patch("/vehicles/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const vehicle = findVehicle(request, response, city);
        if (vehicle == null) return;
        const {colors, showLogo, cars, line: lineId} = request.body ?? {};
        if (lineId !== undefined && lineId !== null) {
            const line = db.prepare("SELECT * FROM lines WHERE id = ? AND city_id = ?").get(Number(lineId), city.id);
            if (line == null || line.type !== vehicle.type) {
                response.status(400).json({error: "invalid_request"});
                return;
            }
            const {objects, vehicles} = cityContent(db, city.id);
            const design = findDesign(db, vehicle.design);
            const others = vehicles.filter((v) => v.id !== vehicle.id);
            const grid = new PowerGrid(objects);
            const energyError =
                grid.problem(objects, parseLine(line), design) ??
                checkEnergy(objects, others, {design, cars: vehicle.cars}, grid);
            if (energyError != null) {
                response.status(409).json({error: energyError});
                return;
            }
        }
        if (colors !== undefined && !checkColors(colors)) {
            response.status(400).json({error: "invalid_colors"});
            return;
        }
        if (cars !== undefined) {
            const design = findDesign(db, vehicle.design);
            const wanted = clampCars(design, cars);
            // more cars of an electric train need more power
            const {objects, vehicles} = cityContent(db, city.id);
            const others = vehicles.filter((v) => v.id !== vehicle.id);
            const energyError =
                wanted > vehicle.cars && vehicle.line_id != null
                    ? checkEnergy(objects, others, {design, cars: wanted})
                    : null;
            if (energyError != null) {
                response.status(409).json({error: energyError});
                return;
            }
            const difference = Math.round(
                (vehiclePrice(design, wanted) - vehiclePrice(design, vehicle.cars)) * priceFactor(city, design),
            );
            if (difference > city.money) {
                response.status(402).json({error: "not_enough_money"});
                return;
            }
            const charged = difference > 0 ? difference : difference * VEHICLE_REFUND;
            db.prepare("UPDATE vehicles SET cars = ?, cost = cost + ? WHERE id = ?").run(
                wanted,
                difference,
                vehicle.id,
            );
            pay(city.id, charged);
        }
        if (colors !== undefined) {
            db.prepare("UPDATE vehicles SET colors = ? WHERE id = ?").run(JSON.stringify(colors), vehicle.id);
        }
        if (showLogo !== undefined) {
            db.prepare("UPDATE vehicles SET show_logo = ? WHERE id = ?").run(showLogo ? 1 : 0, vehicle.id);
        }
        if (lineId !== undefined) {
            db.prepare("UPDATE vehicles SET line_id = ? WHERE id = ?").run(
                lineId == null ? null : Number(lineId),
                vehicle.id,
            );
        }
        answer(response, city.id);
    });

    router.delete("/vehicles/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const vehicle = findVehicle(request, response, city);
        if (vehicle == null) return;
        db.prepare("DELETE FROM vehicles WHERE id = ?").run(vehicle.id);
        pay(city.id, -vehicle.cost * VEHICLE_REFUND);
        answer(response, city.id);
    });

    return router;
}
