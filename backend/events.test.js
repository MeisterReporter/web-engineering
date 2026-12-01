import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {DRIVES, EVENT_SLOT_MINUTES, EVENTS, START_YEAR, YEAR_MINUTES} from "../shared/balancing.js";
import {cityFacts, rollEvent} from "../shared/events.js";

const MINUTE = 60 * 1000;

describe("events api", () => {
    let agent, db, city;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        city = (await agent.post("/api/city").send({lat: 52.52, lon: 13.4})).body;
    });

    const insertEvent = (kind, quest, startsAt = Date.now(), minutes = 30) =>
        db
            .prepare(
                "INSERT INTO events (city_id, kind, params, starts_at, ends_at, quest) VALUES (?, ?, '{}', ?, ?, ?)",
            )
            .run(city.id, kind, startsAt, startsAt + minutes * MINUTE, quest == null ? null : JSON.stringify(quest))
            .lastInsertRowid;

    it("answers with year, effects and events", async () => {
        const res = await agent.get("/api/city/status").expect(200);
        expect(res.body.year).toBe(START_YEAR);
        expect(res.body.events).toEqual([]);
        expect(res.body.effects).toEqual([]);
        expect(res.body.rates.lines).toEqual({});

        insertEvent("city_festival");
        const running = (await agent.get("/api/city/status")).body;
        expect(running.effects).toEqual(EVENTS.city_festival.effects);
        expect(running.events[0]).toMatchObject({kind: "city_festival", seen: false});
        await agent.post(`/api/city/events/${running.events[0].id}/seen`).expect(200);
        expect((await agent.get("/api/city/status")).body.events[0].seen).toBe(true);
        await agent.post("/api/city/events/9999/seen").expect(404);
    });

    it("rolls events for the slots that passed", async () => {
        // a seed whose third slot brings an event
        const facts = cityFacts(city, city.rates);
        let seed = 1;
        while (rollEvent(seed, 3, facts, START_YEAR) == null) seed++;
        const founded = Date.now() - 3.5 * EVENT_SLOT_MINUTES * MINUTE;
        db.prepare("UPDATE cities SET seed = ?, created_at = ?, event_slot = 2").run(seed, founded);

        const events = (await agent.get("/api/city/status")).body.events;
        expect(events).toHaveLength(1);
        expect(events[0].kind).toBe(rollEvent(seed, 3, facts, START_YEAR).kind);
        // the same slot doesn't bring a second event
        expect((await agent.get("/api/city/status")).body.events).toHaveLength(1);
    });

    it("doesn't roll the same kind again while it came a short time ago", async () => {
        const facts = cityFacts(city, city.rates);
        let seed = 1;
        while (rollEvent(seed, 3, facts, START_YEAR) == null) seed++;
        const kind = rollEvent(seed, 3, facts, START_YEAR).kind;
        insertEvent(kind, null, Date.now() - 60 * MINUTE);
        const founded = Date.now() - 3.5 * EVENT_SLOT_MINUTES * MINUTE;
        db.prepare("UPDATE cities SET seed = ?, created_at = ?, event_slot = 2").run(seed, founded);

        const events = (await agent.get("/api/city/status")).body.events;
        expect(events.filter((e) => e.kind === kind)).toHaveLength(1);
    });

    it("announces new technology", async () => {
        const years = DRIVES.bus.electric.year - START_YEAR;
        db.prepare("UPDATE cities SET created_at = ?, event_slot = 9999").run(
            Date.now() - (years + 0.5) * YEAR_MINUTES * MINUTE,
        );
        const answer = (await agent.get("/api/city/status")).body;
        expect(answer.year).toBe(DRIVES.bus.electric.year);
        const news = answer.events.filter((e) => e.kind === "tech");
        expect(news).toHaveLength(1);
        expect(news[0].params).toMatchObject({type: "bus", drive: "electric"});
        expect((await agent.get("/api/city/status")).body.events.filter((e) => e.kind === "tech")).toHaveLength(1);
    });

    it("pays the reward of a reached quest and ends the protest", async () => {
        // no lines, so no line is too expensive
        const id = insertEvent("price_protest", {
            goal: "price",
            target: 1,
            deadline: Date.now() + 10 * MINUTE,
            reward: 1500,
            penalty: 0,
            endsEvent: true,
            state: "open",
        });
        const answer = (await agent.get("/api/city/status")).body;
        const event = answer.events.find((e) => e.id === id);
        expect(event.quest.state).toBe("done");
        expect(answer.effects).toEqual([]);
        expect(answer.money).toBeCloseTo(city.money + 1500, -1);
    });

    it("takes the penalty of a failed quest", async () => {
        insertEvent("clean_mandate", {
            goal: "riders",
            target: 100000,
            deadline: Date.now() - 1000,
            reward: 0,
            penalty: 4000,
            state: "open",
        });
        const answer = (await agent.get("/api/city/status")).body;
        expect(answer.events[0].quest.state).toBe("failed");
        expect(answer.money).toBeCloseTo(city.money - 4000, -1);
    });

    it("books the money with the effects while the event ran", async () => {
        const before = db.prepare("SELECT money FROM cities").pluck().get();
        const rates = city.rates;
        db.prepare("UPDATE cities SET last_tick = ?").run(Date.now() - 20 * MINUTE);
        // the investor gets 5 % of the income for the first 10 minutes
        insertEvent("investor", null, Date.now() - 20 * MINUTE, 10);
        const money = (await agent.get("/api/city/status")).body.money;
        const expected = before + (rates.income * 0.95 - rates.upkeep) * 10 + (rates.income - rates.upkeep) * 10;
        expect(money).toBeCloseTo(expected, 0);
    });
});
