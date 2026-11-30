import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {RESEARCH} from "../shared/balancing.js";
import {unitCost} from "../shared/research.js";
import {starterParts} from "../shared/parts.js";

const draft = {name: "Stadtflitzer", type: "bus", parts: starterParts("bus")};

describe("lab api", () => {
    let agent, db;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        await agent.post("/api/city").send({lat: 52.52, lon: 13.4});
        db.prepare("UPDATE cities SET money = 1000000").run();
    });

    const addLab = () =>
        db
            .prepare(
                "INSERT INTO objects (city_id, type, x, y, rot, level, spent) VALUES (?, 'tech_lab', 60, 60, 0, 1, 0)",
            )
            .run(db.prepare("SELECT id FROM cities").pluck().get());

    it("researches only in a lab, one after another, and charges for it", async () => {
        const none = await agent.post("/api/city/lab/research").send({tech: "bus_body"});
        expect(none.body.error).toBe("no_lab");
        addLab();
        const started = await agent.post("/api/city/lab/research").send({tech: "bus_body"}).expect(201);
        expect(started.body.lab.research.map((r) => r.tech)).toEqual(["bus_body"]);
        expect(started.body.money).toBeCloseTo(1000000 - RESEARCH.bus_body.cost, -1);
        const busy = await agent.post("/api/city/lab/research").send({tech: "rail_body"});
        expect(busy.body.error).toBe("lab_busy");
        const early = await agent.post("/api/city/lab/research").send({tech: "bus_styling"});
        expect(early.body.error).toBe("requires_research");
        await agent.post("/api/city/lab/research").send({tech: "warp_drive"}).expect(400);
    });

    it("saves drafts, releases them for a fee and builds them cheaper and cheaper", async () => {
        const saved = await agent.post("/api/city/lab/designs").send(draft).expect(201);
        const id = saved.body.lab.designs[0].id.slice(7);
        await agent
            .post("/api/city/lab/designs")
            .send({...draft, parts: [{part: "bogie", x: 0, y: 0, z: 0, rot: 0}]})
            .expect(400);
        await agent
            .put(`/api/city/lab/designs/${id}`)
            .send({...draft, name: "Neu"})
            .expect(200);

        addLab();
        const locked = await agent.post(`/api/city/lab/designs/${id}/release`);
        expect(locked.body.error).toBe("requires_research");
        db.prepare("INSERT INTO research (user_id, tech, started_at, ready_at) VALUES (1, 'bus_body', 0, 1)").run();
        // a bus without wheels can be saved, but it doesn't drive and can't be released
        const wheelless = await agent
            .post("/api/city/lab/designs")
            .send({...draft, parts: draft.parts.filter((p) => p.part !== "bus_wheel")})
            .expect(201);
        const broken = wheelless.body.lab.designs.at(-1).id.slice(7);
        const incomplete = await agent.post(`/api/city/lab/designs/${broken}/release`);
        expect(incomplete.body.error).toBe("incomplete");
        const released = await agent.post(`/api/city/lab/designs/${id}/release`).expect(200);
        const design = released.body.lab.designs[0];
        expect(design.kind).toBe("lab");
        expect(design.name).toBe("Neu");
        expect(released.body.money).toBeCloseTo(1000000 - design.designFee, -1);
        // released designs don't change anymore and drafts can't be bought
        await agent.put(`/api/city/lab/designs/${id}`).send(draft).expect(404);
        const market = await agent.get("/api/fleet/designs").expect(200);
        expect(market.body.some((d) => d.id === design.id)).toBe(true);
        expect(unitCost(design, 1)).toBeLessThan(unitCost(design, 0));
    });
});
