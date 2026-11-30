import {beforeEach, describe, expect, it} from "vitest";
import {POLITICS} from "../shared/balancing.js";
import {createTestApp, loginAs} from "./testapp.js";

describe("politics api", () => {
    let agent, db, cityId;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        cityId = (await agent.post("/api/city").send({lat: 52.52, lon: 13.4})).body.id;
        db.prepare("UPDATE cities SET money = 100000, event_slot = 9999").run();
    });

    // the politicians only talk to a big enough company
    const hire = (count) => {
        const insert = db.prepare(
            "INSERT INTO staff (city_id, role, name, look, skills, wage, hired_at) VALUES (?, 'bus_driver', 'Anna Adler', '{}', '{}', 0.25, 0)",
        );
        for (let i = 0; i < count; i++) insert.run(cityId);
    };

    it("needs a company with enough people", async () => {
        await agent.get("/api/city/status").expect(200);
        expect((await agent.post("/api/city/politics/0/donation")).body.error).toBe("locked");
        hire(POLITICS.minStaff);
        await agent.post("/api/city/politics/0/donation").expect(200);
    });

    it("wins politicians with donations and makes laws with the majority", async () => {
        hire(POLITICS.minStaff);
        const state = (await agent.get("/api/city/politics").expect(200)).body;
        expect(state.politicians).toHaveLength(5);
        expect(state.influence).toBe(0);
        const donated = await agent.post("/api/city/politics/0/donation").expect(200);
        expect(donated.body.politics.politicians[0].favor).toBeGreaterThan(0.1);
        expect(donated.body.money).toBeLessThan(100000);

        const early = await agent.post("/api/city/politics/laws/transit_fund");
        expect(early.body.error).toBe("no_majority");
        for (const index of [0, 1, 2]) {
            db.prepare(
                "INSERT OR REPLACE INTO politicians (city_id, idx, favor, updated_at) VALUES (?, ?, 0.9, ?)",
            ).run(cityId, index, Date.now());
        }
        const passed = await agent.post("/api/city/politics/laws/transit_fund").expect(201);
        expect(passed.body.politics.laws.map((l) => l.law)).toEqual(["transit_fund"]);
        expect(passed.body.effects.some((e) => e.key === "income")).toBe(true);
        // the newspaper reports it
        expect(passed.body.events.some((e) => e.kind === "lobby_report")).toBe(true);
        await agent.post("/api/city/politics/laws/transit_fund").expect(409);
    });

    it("turns a promise into a quest, a broken one costs the favor", async () => {
        hire(POLITICS.minStaff);
        const promised = await agent.post("/api/city/politics/1/promise").expect(200);
        const quest = promised.body.events.find((e) => e.kind === "promise");
        expect(quest.quest.state).toBe("open");
        expect(promised.body.politics.politicians[1].favor).toBeGreaterThan(0.3);
        await agent.post("/api/city/politics/1/promise").expect(409);

        db.prepare("UPDATE events SET quest = json_set(quest, '$.deadline', 0) WHERE kind = 'promise'").run();
        const after = (await agent.get("/api/city/politics").expect(200)).body;
        expect(after.politicians[1].favor).toBeLessThan(0.1);
    });
});
