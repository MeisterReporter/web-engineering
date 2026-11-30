import {beforeEach, describe, expect, it, vi} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {DRIVES, START_YEAR, TENDER_FEE, TENDER_SECONDS, VEHICLE_CATALOG, YEAR_MINUTES} from "../shared/balancing.js";

const wishes = {
    layout: {front: 2, rear: 1, segments: "rwdwwwrwd", roof: {}, doubleDecker: true},
    maxSpeed: 90,
    consumption: 0.4,
    price: 3000,
};

describe("fleet api", () => {
    let agent, db, city;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        city = (await agent.post("/api/city").send({lat: 52.52, lon: 13.4})).body;
    });

    it("lists the catalog", async () => {
        const res = await agent.get("/api/fleet/designs").expect(200);
        expect(res.body).toHaveLength(Object.keys(VEHICLE_CATALOG).length);
        expect(res.body[0].id).toMatch(/^catalog:/);
    });

    it("runs a tender: fee, offers after the waiting time, accepted offer becomes a design", async () => {
        const created = await agent.post("/api/fleet/tenders").send({type: "bus", wishes}).expect(201);
        expect(created.body.offers).toBe(null);
        const money = (await agent.get("/api/city")).body.money;
        expect(money).toBeLessThan(city.money - TENDER_FEE + 100);

        await agent.post(`/api/fleet/tenders/${created.body.id}/accept`).send({offer: 0}).expect(409);

        vi.useFakeTimers({now: Date.now() + TENDER_SECONDS * 1000 + 1000, toFake: ["Date"]});
        const list = (await agent.get("/api/fleet/tenders").expect(200)).body;
        expect(list[0].offers.length).toBeGreaterThan(0);

        const accepted = await agent.post(`/api/fleet/tenders/${created.body.id}/accept`).send({offer: 1}).expect(201);
        expect(accepted.body.id).toMatch(/^custom:/);
        expect(accepted.body).toMatchObject(list[0].offers[1]);
        await agent.post(`/api/fleet/tenders/${created.body.id}/accept`).send({offer: 0}).expect(409);
        vi.useRealTimers();

        const designs = (await agent.get("/api/fleet/designs")).body;
        expect(designs.at(-1).id).toBe(accepted.body.id);
    });

    it("rejects wishes outside of the limits", async () => {
        const res = await agent.post("/api/fleet/tenders").send({type: "bus", wishes: {...wishes, maxSpeed: 999}});
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("invalid_wishes");
    });

    it("only takes tenders for drives that exist in the year of the city", async () => {
        const maglev = {...wishes, drive: "maglev", maxSpeed: 400, consumption: 30, price: 30000};
        maglev.layout = {front: 1, roof: null, doubleDecker: false};
        const early = await agent.post("/api/fleet/tenders").send({type: "train", wishes: maglev});
        expect(early.status).toBe(409);
        expect(early.body.error).toBe("drive_unavailable");

        const years = DRIVES.train.maglev.year - START_YEAR;
        db.prepare("UPDATE cities SET created_at = ?, event_slot = 9999").run(
            Date.now() - (years + 0.5) * YEAR_MINUTES * 60000,
        );
        const tender = (await agent.post("/api/fleet/tenders").send({type: "train", wishes: maglev}).expect(201)).body;
        expect(tender.wishes).toMatchObject({drive: "maglev", year: DRIVES.train.maglev.year});
    });

    it("doesn't let other players buy a design", async () => {
        const created = (await agent.post("/api/fleet/tenders").send({type: "bus", wishes})).body;
        db.prepare("UPDATE tenders SET ready_at = 0").run();
        const design = (await agent.post(`/api/fleet/tenders/${created.id}/accept`).send({offer: 0})).body;
        expect(design.id).toMatch(/^custom:/);
        // another player would get "invalid_design", see the lines tests; here only the owner check
        const owner = db
            .prepare("SELECT user_id FROM designs WHERE id = ?")
            .pluck()
            .get(Number(design.id.slice(7)));
        const anna = db.prepare("SELECT id FROM users WHERE username = 'anna'").pluck().get();
        expect(owner).toBe(anna);
    });
});

describe("company", () => {
    it("saves name and logo", async () => {
        const {app, db} = createTestApp();
        const agent = await loginAs(app, db, "anna");
        await agent.patch("/api/me").send({company: "Pixel Bahn & Bus"}).expect(200);
        await agent.patch("/api/me").send({company: "x"}).expect(400);
        const logo = "0123456789abcdef".repeat(15) + ".".repeat(16);
        await agent.patch("/api/me").send({logo}).expect(200);
        await agent.patch("/api/me").send({logo: "zz"}).expect(400);
        const me = (await agent.get("/api/me")).body;
        expect(me.company).toBe("Pixel Bahn & Bus");
        expect(me.logo).toBe(logo);
    });
});

describe("tutorials", () => {
    it("remembers the tutorials a player has seen", async () => {
        const {app, db} = createTestApp();
        const agent = await loginAs(app, db, "anna");
        expect((await agent.get("/api/me")).body.tutorials).toEqual([]);
        await agent.patch("/api/me").send({tutorialSeen: "welcome"}).expect(200);
        await agent.patch("/api/me").send({tutorialSeen: "unlock:train_station"}).expect(200);
        await agent.patch("/api/me").send({tutorialSeen: "welcome"}).expect(200);
        await agent.patch("/api/me").send({tutorialSeen: "<script>"}).expect(400);
        expect((await agent.get("/api/me")).body.tutorials).toEqual(["welcome", "unlock:train_station"]);
    });
});
