import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, deliver, loginAs} from "./testapp.js";
import {GRID_SIZE} from "../shared/balancing.js";
import {isWater} from "../shared/terrain.js";
import {Occupancy} from "../shared/grid.js";
import {runSimulation} from "../shared/simulation.js";

function landCell(field) {
    for (let y = 10; y < GRID_SIZE; y++) {
        for (let x = 20; x < GRID_SIZE; x++) {
            if (!isWater(field, x, y)) return {x, y};
        }
    }
    return null;
}

describe("solo test api", () => {
    let agent, db, city;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        city = (await agent.post("/api/city").send({lat: 52.52, lon: 13.4})).body;
    });

    it("runs a solo test on the server with the same result as the client", async () => {
        const started = (await agent.post("/api/solo").expect(201)).body;
        expect(started.city.objects).toHaveLength(city.objects.length);

        const inputs = [{tick: 0, type: "commuter", count: 50, ...landCell(city)}];
        const res = await agent.post(`/api/solo/${started.id}/finish`).send({inputs}).expect(200);
        const local = runSimulation({city: started.city, seed: started.seed, inputs});
        expect(res.body.defenderWon).toBe(local.defenderWon);
        expect(res.body.history).toEqual(local.history);
        expect(res.body.attackerRating).toBe(0);
        expect(res.body.attackerMoney).toBe(0);
    });

    it("simulates the bus lines of the snapshot by their timetable like the client", async () => {
        const occupancy = new Occupancy(city.objects);
        const road = city.objects.filter((o) => o.type === "road");
        const spots = [];
        for (const r of road) {
            for (const [dx, dy] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
            ]) {
                if (occupancy.get(r.x + dx, r.y + dy) == null && r.x + dx < GRID_SIZE && r.x + dx >= 0) {
                    spots.push({x: r.x + dx, y: r.y + dy});
                }
            }
        }
        let objects = city.objects;
        for (const spot of [spots[0], spots.at(-1), ...spots.slice(1, 8)]) {
            if (objects.filter((o) => o.type === "bus_stop").length === 2) break;
            const res = await agent.post("/api/city/objects").send({type: "bus_stop", ...spot});
            if (res.status === 201) objects = res.body.objects;
        }
        const stops = objects.filter((o) => o.type === "bus_stop").map((o) => o.id);
        const line = (await agent.post("/api/city/lines").send({type: "bus", stops}).expect(201)).body.lines[0];
        // a depot somewhere free
        const free = new Occupancy(objects);
        let depot = false;
        for (let y = 0; y < 60 && !depot; y++) {
            for (let x = 45; x < 60 && !depot; x++) {
                if ([0, 1].every((dx) => [0, 1].every((dy) => free.get(x + dx, y + dy) == null))) {
                    depot = (await agent.post("/api/city/objects").send({type: "bus_depot", x, y})).status === 201;
                }
            }
        }
        await agent.post(`/api/city/lines/${line.id}/vehicles`).send({design: "catalog:envira"}).expect(201);
        await agent.post(`/api/city/lines/${line.id}/vehicles`).send({design: "catalog:citara"}).expect(201);
        await deliver(agent, db);

        const started = (await agent.post("/api/solo").expect(201)).body;
        expect(started.city.vehicles).toHaveLength(2);
        expect(started.city.vehicles[0].design.name).toBe("Envira 400");
        const inputs = [{tick: 0, type: "commuter", count: 50, ...landCell(city)}];
        const local = runSimulation({city: started.city, seed: started.seed, inputs, startMinute: started.startMinute});
        const res = await agent.post(`/api/solo/${started.id}/finish`).send({inputs}).expect(200);
        expect(res.body.history).toEqual(local.history);
        expect(res.body.health).toBe(local.health);
    });

    it("can only be finished once and only by the player", async () => {
        const started = (await agent.post("/api/solo").expect(201)).body;
        await agent.post(`/api/solo/${started.id}/finish`).send({inputs: []}).expect(200);
        const again = await agent.post(`/api/solo/${started.id}/finish`).send({inputs: []}).expect(409);
        expect(again.body.error).toBe("test_finished");
    });

    it("checks the budget on the server", async () => {
        const started = (await agent.post("/api/solo").expect(201)).body;
        const cell = landCell(city);
        const inputs = [];
        for (let i = 0; i < 13; i++) inputs.push({tick: i, type: "commuter", count: 50, ...cell});
        const res = await agent.post(`/api/solo/${started.id}/finish`).send({inputs}).expect(400);
        expect(res.body.error).toBe("over_budget");
    });
});
