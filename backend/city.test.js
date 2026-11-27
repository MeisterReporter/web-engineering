import {describe, expect, it} from "vitest";
import request from "supertest";
import {createTestApp, loginAs} from "./testapp.js";
import {GRID_SIZE, START_MONEY} from "../shared/balancing.js";

describe("city api", () => {
    it("needs a login", async () => {
        const {app} = createTestApp();
        await request(app).get("/api/city").expect(401);
        await request(app).get("/api/terrain/tiles/13/1/1.png").expect(401);
    });

    it("creates a city from the height tiles", async () => {
        const {app, db} = createTestApp();
        const agent = await loginAs(app, db, "anna");

        await agent.get("/api/city").expect(404);
        await agent.post("/api/city").send({lat: 99, lon: 0}).expect(400);
        const res = await agent.post("/api/city").send({lat: 52.52, lon: 13.4}).expect(201);
        expect(res.body.heights).toHaveLength((GRID_SIZE + 1) ** 2);
        expect(res.body.money).toBeCloseTo(START_MONEY, 0);
        expect(res.body.objects.some((o) => o.type === "road" && o.generated === 1)).toBe(true);
        expect(res.body.objects.filter((o) => o.type === "power_plant")).toHaveLength(1);
        await agent.post("/api/city").send({lat: 52.52, lon: 13.4}).expect(409);

        const again = await agent.get("/api/city").expect(200);
        expect(again.body.seed).toBe(res.body.seed);
    });

    it("restarts at another place", async () => {
        const {app, db} = createTestApp();
        const agent = await loginAs(app, db, "anna");
        await agent.post("/api/city").send({lat: 52.52, lon: 13.4}).expect(201);
        db.prepare("UPDATE cities SET money = 5").run();
        const res = await agent.post("/api/city/restart").send({lat: 48.1, lon: 11.5}).expect(200);
        expect(res.body.lat).toBe(48.1);
        expect(res.body.money).toBeCloseTo(START_MONEY, 0);
    });

    it("serves tiles through the cache", async () => {
        const {app, db} = createTestApp();
        const agent = await loginAs(app, db, "anna");
        const res = await agent.get("/api/terrain/tiles/13/4401/2686.png").expect(200);
        expect(res.headers["content-type"]).toMatch(/png/);
        await agent.get("/api/terrain/tiles/13/-1/2686.png").expect(400);
    });
});
