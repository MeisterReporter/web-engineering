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

    const headquarters = (level) =>
        db
            .prepare(
                "INSERT INTO objects (city_id, type, x, y, rot, level, spent) VALUES (?, 'headquarters', 60, 60, 0, ?, 0)",
            )
            .run(cityId, level);

    it("needs the headquarters, every level allows more of the policy", async () => {
        const wanted = {wage: 10, bans: {drugs: true}, security: 3};
        expect((await agent.patch("/api/city/policy").send({policy: wanted})).body.error).toBe("locked");
        headquarters(1);
        const first = (await agent.patch("/api/city/policy").send({policy: wanted}).expect(200)).body.policy;
        expect(first.wage).toBe(10);
        expect(first.bans.drugs).toBe(false);
        expect(first.security).toBe(1);
        db.prepare("UPDATE objects SET level = 3 WHERE type = 'headquarters'").run();
        const third = (await agent.patch("/api/city/policy").send({policy: wanted}).expect(200)).body.policy;
        expect(third.bans.drugs).toBe(true);
        expect(third.security).toBe(3);
    });

    it("sets wages, bans and security, a drug ban is liked", async () => {
        headquarters(2);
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
