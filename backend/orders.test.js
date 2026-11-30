import {beforeEach, describe, expect, it} from "vitest";
import {buildDepot, createTestApp, deliver, loginAs, setupBusLine} from "./testapp.js";
import {defaultLayout} from "../shared/vehicles.js";

const draft = {name: "Kiezbus", type: "bus", drive: "diesel", layout: {...defaultLayout("bus"), front: 1}};

describe("orders", () => {
    let test, anna, ben, annaCity, benCity;

    beforeEach(async () => {
        test = createTestApp();
        anna = await loginAs(test.app, test.db, "anna");
        ben = await loginAs(test.app, test.db, "ben");
        annaCity = (await anna.post("/api/city").send({lat: 52.52, lon: 13.4})).body;
        benCity = (await ben.post("/api/city").send({lat: 48.13, lon: 11.57})).body;
        test.db.prepare("UPDATE cities SET money = 500000").run();
        // anna has a lab with buses researched
        const annaId = test.db.prepare("SELECT user_id FROM cities WHERE id = ?").pluck().get(annaCity.id);
        test.db
            .prepare(
                "INSERT INTO objects (city_id, type, x, y, rot, level, spent) VALUES (?, 'tech_lab', 60, 60, 0, 1, 0)",
            )
            .run(annaCity.id);
        test.db
            .prepare("INSERT INTO research (user_id, tech, started_at, ready_at) VALUES (?, 'bus_body', 0, 1)")
            .run(annaId);
    });

    const releasedDesign = async () => {
        const saved = await anna.post("/api/city/lab/designs").send(draft).expect(201);
        const id = saved.body.lab.designs[0].id.slice(7);
        await anna.post(`/api/city/lab/designs/${id}/release`).expect(200);
        return id;
    };

    it("sells own designs to other companies, the lab builds them and the maker gets paid", async () => {
        const id = await releasedDesign();
        await anna.put(`/api/city/lab/designs/${id}/offer`).send({price: -5}).expect(400);
        await anna.put(`/api/city/lab/designs/${id}/offer`).send({price: 6000}).expect(200);

        const market = (await ben.get("/api/fleet/designs").expect(200)).body;
        const offer = market.find((d) => d.id === `custom:${id}`);
        expect(offer.marketPrice).toBe(6000);
        expect(offer.makerName).toBe("anna");

        const {stops, objects} = await setupBusLine(ben, benCity);
        const line = (await ben.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        expect(await buildDepot(ben, objects)).toBe(true);
        const ordered = (
            await ben
                .post(`/api/city/lines/${line.id}/vehicles`)
                .send({design: `custom:${id}`})
                .expect(201)
        ).body;
        expect(ordered.orders[0].price).toBe(6000);
        expect(ordered.orders[0].ready_at).toBeGreaterThan(Date.now());
        const production = (await anna.get("/api/city").expect(200)).body.production;
        expect(production).toHaveLength(1);
        expect(production[0].buyer).toBe("ben");

        const annaBefore = (await anna.get("/api/city/status").expect(200)).body.money;
        const delivered = await deliver(ben, test.db);
        expect(delivered.vehicles[0].line_id).toBe(line.id);
        expect(delivered.money).toBeCloseTo(ordered.money - 6000, -1);
        const annaAfter = (await anna.get("/api/city/status").expect(200)).body.money;
        expect(annaAfter - annaBefore).toBeCloseTo(6000 - production[0].cost, -1);

        // taken back from the market, nobody else can order it
        await anna.put(`/api/city/lab/designs/${id}/offer`).send({price: null}).expect(200);
        const again = await ben.post(`/api/city/lines/${line.id}/vehicles`).send({design: `custom:${id}`});
        expect(again.status).toBe(400);
    });

    it("waits with the delivery until the money is there", async () => {
        const {stops, objects} = await setupBusLine(ben, benCity);
        const line = (await ben.post("/api/city/lines").send({type: "bus", stops})).body.lines[0];
        expect(await buildDepot(ben, objects)).toBe(true);
        const ordered = (await ben.post(`/api/city/lines/${line.id}/vehicles`).expect(201)).body;
        // the money of every open order has to be there when ordering
        test.db.prepare("UPDATE cities SET money = ? WHERE id = ?").run(ordered.orders[0].price, benCity.id);
        const tooMuch = await ben.post(`/api/city/lines/${line.id}/vehicles`);
        expect(tooMuch.body.error).toBe("not_enough_money");

        test.db.prepare("UPDATE cities SET money = 0 WHERE id = ?").run(benCity.id);
        const waiting = await deliver(ben, test.db);
        expect(waiting.vehicles).toHaveLength(0);
        expect(waiting.orders).toHaveLength(1);
        test.db.prepare("UPDATE cities SET money = 100000 WHERE id = ?").run(benCity.id);
        expect((await deliver(ben, test.db)).vehicles).toHaveLength(1);
    });
});
