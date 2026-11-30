import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";

describe("company policy and newspaper", () => {
    let agent, db, cityId;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        cityId = (await agent.post("/api/city").send({lat: 52.52, lon: 13.4})).body.id;
        db.prepare("UPDATE cities SET money = 100000, event_slot = 9999").run();
    });

    const report = (kind) =>
        Number(
            db
                .prepare("INSERT INTO events (city_id, kind, params, starts_at, ends_at) VALUES (?, ?, '{}', ?, ?)")
                .run(cityId, kind, Date.now() - 1000, Date.now() + 600000).lastInsertRowid,
        );

    it("sets wages, bans and security, a drug ban is liked", async () => {
        await agent
            .patch("/api/city/policy")
            .send({policy: {wage: 99, bans: {}, security: 1}})
            .expect(400);
        const plain = (await agent.get("/api/city/status").expect(200)).body.rates.public.opinion;
        const banned = await agent
            .patch("/api/city/policy")
            .send({policy: {wage: 10, bans: {drugs: true}, security: 1}})
            .expect(200);
        expect(banned.body.policy.wage).toBe(10);
        expect(banned.body.rates.public.opinion).toBeGreaterThan(plain);
        expect(banned.body.rates.public.morale).toBeGreaterThan(0.6);
    });

    it("answers a strike once: more wage ends it", async () => {
        const id = report("strike");
        await agent.post(`/api/city/events/${id}/respond`).send({response: "dance"}).expect(400);
        const answered = await agent.post(`/api/city/events/${id}/respond`).send({response: "raise"}).expect(200);
        expect(answered.body.policy.wage).toBe(10);
        expect(answered.body.events.find((e) => e.id === id).ends_at).toBeLessThanOrEqual(Date.now());
        await agent.post(`/api/city/events/${id}/respond`).send({response: "ignore"}).expect(400);
    });

    it("lets ignoring a report hurt the opinion for a while", async () => {
        const before = (await agent.get("/api/city/status").expect(200)).body.rates.public.opinion;
        const id = report("complaint");
        const ignored = await agent.post(`/api/city/events/${id}/respond`).send({response: "ignore"}).expect(200);
        expect(ignored.body.rates.public.opinion).toBeLessThan(before);
        expect(ignored.body.events.some((e) => e.kind === "response")).toBe(false);
    });
});
