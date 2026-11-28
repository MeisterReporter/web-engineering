import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {GRID_SIZE} from "../shared/balancing.js";
import {isWater} from "../shared/terrain.js";
import {runSimulation} from "../shared/simulation.js";

function landCell(heights) {
    for (let y = 10; y < GRID_SIZE; y++) {
        for (let x = 20; x < GRID_SIZE; x++) {
            if (!isWater(heights, x, y)) return {x, y};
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

        const inputs = [{tick: 0, type: "commuter", count: 50, ...landCell(city.heights)}];
        const res = await agent.post(`/api/solo/${started.id}/finish`).send({inputs}).expect(200);
        const local = runSimulation({city: started.city, seed: started.seed, inputs});
        expect(res.body.defenderWon).toBe(local.defenderWon);
        expect(res.body.history).toEqual(local.history);
        expect(res.body.attackerRating).toBe(0);
        expect(res.body.attackerMoney).toBe(0);
    });

    it("can only be finished once and only by the player", async () => {
        const started = (await agent.post("/api/solo").expect(201)).body;
        await agent.post(`/api/solo/${started.id}/finish`).send({inputs: []}).expect(200);
        const again = await agent.post(`/api/solo/${started.id}/finish`).send({inputs: []}).expect(409);
        expect(again.body.error).toBe("test_finished");
    });

    it("checks the budget on the server", async () => {
        const started = (await agent.post("/api/solo").expect(201)).body;
        const cell = landCell(city.heights);
        const inputs = [];
        for (let i = 0; i < 13; i++) inputs.push({tick: i, type: "commuter", count: 50, ...cell});
        const res = await agent.post(`/api/solo/${started.id}/finish`).send({inputs}).expect(400);
        expect(res.body.error).toBe("over_budget");
    });
});
