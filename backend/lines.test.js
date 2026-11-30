import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {MAX_OFFLINE_HOURS, START_YEAR, VEHICLE_CATALOG, VEHICLE_REFUND, YEAR_MINUTES} from "../shared/balancing.js";
import {catalogDesign, vehiclePrice} from "../shared/vehicles.js";

const BUS_PRICE = vehiclePrice(catalogDesign("catalog:citara"));
import {Occupancy} from "../shared/grid.js";

/**
 * Two bus stops at the ends of a generated road and a bus depot somewhere.
 */
async function setupBusLine(agent, city) {
    const occupancy = new Occupancy(city.objects);
    const road = city.objects.filter((o) => o.type === "road");
    const free = (x, y) => occupancy.get(x, y) == null && x >= 0 && y >= 0 && x < 64 && y < 64;
    const spots = [];
    for (const r of road) {
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            if (free(r.x + dx, r.y + dy)) spots.push({x: r.x + dx, y: r.y + dy});
        }
    }
    // the generated roads are all connected, but a stop can fail on a steep cell, so try until two are built
    let objects = city.objects;
    const stops = [];
    const candidates = [spots[0], spots.at(-1), ...spots.slice(1, 10), ...spots.slice(-10, -1)];
    for (const spot of candidates) {
        if (stops.length === 2) break;
        const res = await agent.post("/api/city/objects").send({type: "bus_stop", ...spot});
        if (res.status !== 201) continue;
        objects = res.body.objects;
        stops.push(objects.find((o) => o.type === "bus_stop" && o.x === spot.x && o.y === spot.y).id);
    }
    return {stops, objects};
}

async function buildDepot(agent, objects) {
    const occupancy = new Occupancy(objects);
    for (let y = 0; y < 60; y++) {
        for (let x = 45; x < 60; x++) {
            if ([0, 1].every((dx) => [0, 1].every((dy) => occupancy.get(x + dx, y + dy) == null))) {
                const res = await agent.post("/api/city/objects").send({type: "bus_depot", x, y});
                if (res.status === 201) return true;
            }
        }
    }
    return false;
}

describe("lines api", () => {
    let agent, db, city;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        city = (await agent.post("/api/city").send({lat: 52.52, lon: 13.4})).body;
    });

    it("creates lines between connected stops", async () => {
        const {stops} = await setupBusLine(agent, city);
        const res = await agent.post("/api/city/lines").send({type: "bus", stops}).expect(201);
        expect(res.body.lines).toHaveLength(1);
        expect(res.body.lines[0].stops).toEqual(stops);

        const wrong = await agent.post("/api/city/lines").send({type: "train", stops});
        expect(wrong.body.error).toBe("wrong_station");
    });

    it("does not demolish stations that are used by a line", async () => {
        const {stops} = await setupBusLine(agent, city);
        await agent.post("/api/city/lines").send({type: "bus", stops}).expect(201);
        const res = await agent.delete(`/api/city/objects/${stops[0]}`).expect(409);
        expect(res.body.error).toBe("station_in_use");
    });

    it("needs a depot for vehicles and refunds them", async () => {
        const {stops, objects} = await setupBusLine(agent, city);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];

        const noDepot = await agent.post(`/api/city/lines/${line.id}/vehicles`).expect(409);
        expect(noDepot.body.error).toBe("no_depot_space");

        expect(await buildDepot(agent, objects)).toBe(true);

        const bought = await agent.post(`/api/city/lines/${line.id}/vehicles`).expect(201);
        expect(bought.body.vehicles).toHaveLength(1);
        expect(bought.body.rates.upkeep).toBeGreaterThan(0);

        const before = bought.body.money;
        const sold = await agent.delete(`/api/city/vehicles/${bought.body.vehicles[0].id}`).expect(200);
        expect(sold.body.money).toBeCloseTo(before + BUS_PRICE * VEHICLE_REFUND, 0);
    });

    it("deletes a line and keeps its vehicles in the depot", async () => {
        const {stops, objects} = await setupBusLine(agent, city);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        expect(await buildDepot(agent, objects)).toBe(true);
        await agent.post(`/api/city/lines/${line.id}/vehicles`).expect(201);
        const bought = (await agent.post(`/api/city/lines/${line.id}/vehicles`).expect(201)).body;

        const res = await agent.delete(`/api/city/lines/${line.id}`).expect(200);
        expect(res.body.lines).toHaveLength(0);
        expect(res.body.vehicles).toHaveLength(2);
        expect(res.body.vehicles.every((v) => v.line_id === null)).toBe(true);
        expect(res.body.money).toBeCloseTo(bought.money, -1);
        await agent.delete(`/api/city/lines/${line.id}`).expect(404);

        // the stops can be demolished again
        await agent.delete(`/api/city/objects/${stops[0]}`).expect(200);
    });

    it("puts vehicles into the depot and onto another line", async () => {
        const {stops, objects} = await setupBusLine(agent, city);
        const first = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        const second = (await agent.post("/api/city/lines").send({type: "bus", stops: [...stops].reverse()})).body
            .lines[1];
        expect(await buildDepot(agent, objects)).toBe(true);
        const bought = (await agent.post(`/api/city/lines/${first.id}/vehicles`).expect(201)).body;
        const vehicle = bought.vehicles[0];

        const stored = await agent.patch(`/api/city/vehicles/${vehicle.id}`).send({line: null}).expect(200);
        expect(stored.body.vehicles[0].line_id).toBe(null);
        // in the depot it costs less upkeep
        expect(stored.body.rates.upkeep).toBeLessThan(bought.rates.upkeep);
        const moved = await agent.patch(`/api/city/vehicles/${vehicle.id}`).send({line: second.id}).expect(200);
        expect(moved.body.vehicles[0].line_id).toBe(second.id);
        await agent.patch(`/api/city/vehicles/${vehicle.id}`).send({line: 9999}).expect(400);
    });

    it("changes the stops of a line", async () => {
        const {stops} = await setupBusLine(agent, city);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        const res = await agent
            .patch(`/api/city/lines/${line.id}`)
            .send({stops: [...stops].reverse()})
            .expect(200);
        expect(res.body.lines[0].stops).toEqual([...stops].reverse());
        const wrong = await agent.patch(`/api/city/lines/${line.id}`).send({stops: [stops[0]]});
        expect(wrong.body.error).toBe("too_few_stops");
    });

    it("changes timetable and ticket price of a line", async () => {
        const {stops} = await setupBusLine(agent, city);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        const timetable = [
            {from: 0, interval: 60},
            {from: 7, interval: 5},
        ];
        const res = await agent.patch(`/api/city/lines/${line.id}`).send({timetable, price: 3.5}).expect(200);
        expect(res.body.lines[0].timetable).toEqual(timetable);
        expect(res.body.lines[0].price).toBe(3.5);
        await agent
            .patch(`/api/city/lines/${line.id}`)
            .send({timetable: [{from: 3, interval: 5}]})
            .expect(400);
        await agent.patch(`/api/city/lines/${line.id}`).send({price: 1000}).expect(400);
    });

    it("buys vehicles of a design with colors and changes them", async () => {
        const {stops, objects} = await setupBusLine(agent, city);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        expect(await buildDepot(agent, objects)).toBe(true);

        const colors = ["#112233", "#445566", "#778899"];
        await agent.post(`/api/city/lines/${line.id}/vehicles`).send({design: "catalog:desira"}).expect(400);
        await agent
            .post(`/api/city/lines/${line.id}/vehicles`)
            .send({design: "catalog:envira", colors: ["red"]})
            .expect(400);
        const bought = (
            await agent
                .post(`/api/city/lines/${line.id}/vehicles`)
                .send({design: "catalog:envira", colors, showLogo: false})
                .expect(201)
        ).body;
        const vehicle = bought.vehicles[0];
        expect(vehicle.design.name).toBe("Envira 400");
        expect(vehicle.colors).toEqual(colors);
        expect(vehicle.show_logo).toBe(false);
        expect(bought.money).toBeCloseTo(
            city.money - 2 * 300 - 2000 - vehiclePrice(catalogDesign("catalog:envira")),
            -1,
        );

        const changed = await agent
            .patch(`/api/city/vehicles/${vehicle.id}`)
            .send({colors: ["#ffffff", "#000000", "#ff0000"], showLogo: true})
            .expect(200);
        expect(changed.body.vehicles[0].colors[2]).toBe("#ff0000");
        expect(changed.body.vehicles[0].show_logo).toBe(true);
    });

    it("only sells vehicles that are on the market, subsidies make them cheaper", async () => {
        const {stops, objects} = await setupBusLine(agent, city);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        expect(await buildDepot(agent, objects)).toBe(true);
        const res = await agent.post(`/api/city/lines/${line.id}/vehicles`).send({design: "catalog:ecitara"});
        expect(res.status).toBe(409);
        expect(res.body.error).toBe("design_unavailable");

        const years = VEHICLE_CATALOG.ecitara.year - START_YEAR;
        db.prepare("UPDATE cities SET created_at = ?, event_slot = 9999").run(
            Date.now() - (years + 0.5) * YEAR_MINUTES * 60000,
        );
        db.prepare("INSERT INTO events (city_id, kind, starts_at, ends_at) VALUES (?, 'ev_subsidy', ?, ?)").run(
            city.id,
            Date.now() - 1000,
            Date.now() + 600000,
        );
        // electric buses charge in the depot, a wind turbine and a substation next to it give the power
        const depot = db.prepare("SELECT * FROM objects WHERE city_id = ? AND type = 'bus_depot'").get(city.id);
        const insert = db.prepare(
            "INSERT INTO objects (city_id, type, x, y, rot, level, spent) VALUES (?, ?, ?, ?, 0, 1, 0)",
        );
        insert.run(city.id, "substation", depot.x + 2, depot.y);
        insert.run(city.id, "wind_turbine", depot.x + 3, depot.y);
        const money = (await agent.get("/api/city/status")).body.money;
        const bought = (
            await agent.post(`/api/city/lines/${line.id}/vehicles`).send({design: "catalog:ecitara"}).expect(201)
        ).body;
        expect(bought.vehicles[0].cost).toBe(Math.round(VEHICLE_CATALOG.ecitara.price * 0.7));
        expect(bought.money).toBeCloseTo(money - bought.vehicles[0].cost, -1);
        expect(bought.rates.lines[line.id].satisfaction).toBeGreaterThan(0);
    });

    it("pays offline income for max. 24 hours", async () => {
        const rates = city.rates;
        expect(rates.income).toBeGreaterThan(rates.upkeep);
        db.prepare("UPDATE cities SET last_tick = ?").run(Date.now() - 48 * 3600 * 1000);
        const res = await agent.get("/api/city").expect(200);
        const expected = city.money + (rates.income - rates.upkeep) * MAX_OFFLINE_HOURS * 60;
        expect(res.body.money).toBeCloseTo(expected, 0);
    });
});
