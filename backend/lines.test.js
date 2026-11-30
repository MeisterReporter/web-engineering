import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {MAX_OFFLINE_HOURS, VEHICLE_REFUND, VEHICLES} from "../shared/balancing.js";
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
        expect(sold.body.money).toBeCloseTo(before + VEHICLES.bus.cost * VEHICLE_REFUND, 0);
    });

    it("deletes a line and sells its vehicles", async () => {
        const {stops, objects} = await setupBusLine(agent, city);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        expect(await buildDepot(agent, objects)).toBe(true);
        await agent.post(`/api/city/lines/${line.id}/vehicles`).expect(201);
        const bought = (await agent.post(`/api/city/lines/${line.id}/vehicles`).expect(201)).body;

        const res = await agent.delete(`/api/city/lines/${line.id}`).expect(200);
        expect(res.body.lines).toHaveLength(0);
        expect(res.body.vehicles).toHaveLength(0);
        expect(res.body.money).toBeCloseTo(bought.money + 2 * VEHICLES.bus.cost * VEHICLE_REFUND, 0);
        await agent.delete(`/api/city/lines/${line.id}`).expect(404);

        // the stops can be demolished again
        await agent.delete(`/api/city/objects/${stops[0]}`).expect(200);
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
