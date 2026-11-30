import {beforeEach, describe, expect, it, vi} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {BRIDGE_COST_FACTOR, BUILDINGS, DEMOLISH_REFUND, GRID_SIZE, MOVE_FEE} from "../shared/balancing.js";
import {isWater} from "../shared/terrain.js";
import {Occupancy} from "../shared/grid.js";

/**
 * Finds a free, flat spot for the given size. The fake tile has sea at the start of every tile.
 */
function freeSpot(city, w = 1, h = 1) {
    const occupancy = new Occupancy(city.objects);
    for (let y = 0; y < GRID_SIZE - h; y++) {
        for (let x = 45; x < GRID_SIZE - w; x++) {
            let free = true;
            for (let dy = 0; dy < h; dy++) {
                for (let dx = 0; dx < w; dx++) {
                    if (occupancy.get(x + dx, y + dy) != null) free = false;
                }
            }
            if (free) return {x, y};
        }
    }
    throw new Error("no free spot");
}

describe("build api", () => {
    let agent, db, city;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        city = (await agent.post("/api/city").send({lat: 52.52, lon: 13.4})).body;
    });

    it("builds and pays for an object", async () => {
        const spot = freeSpot(city);
        const res = await agent
            .post("/api/city/objects")
            .send({type: "bus_stop", ...spot, rot: 0})
            .expect(201);
        expect(res.body.money).toBeCloseTo(city.money - BUILDINGS.bus_stop.cost, 0);
        expect(res.body.objects.some((o) => o.type === "bus_stop" && o.x === spot.x)).toBe(true);

        const again = await agent
            .post("/api/city/objects")
            .send({type: "bus_stop", ...spot, rot: 0})
            .expect(409);
        expect(again.body.error).toBe("occupied");
    });

    it("rejects invalid places, locked objects and missing money", async () => {
        await agent.post("/api/city/objects").send({type: "road", x: -1, y: 0}).expect(409);
        await agent.post("/api/city/objects").send({type: "castle", x: 1, y: 1}).expect(400);

        const locked = await agent.post("/api/city/objects").send({type: "airport", ...freeSpot(city, 4, 4)});
        expect(locked.body.error).toBe("locked");

        db.prepare("UPDATE cities SET money = 10").run();
        const poor = await agent.post("/api/city/objects").send({type: "park", ...freeSpot(city, 2, 2)});
        expect(poor.status).toBe(402);
        expect(poor.body.error).toBe("not_enough_money");
    });

    it("comes with a town hall that can't be built, moved or demolished", async () => {
        const hall = city.objects.find((o) => o.type === "town_hall");
        expect(hall).toBeDefined();
        expect((await agent.delete(`/api/city/objects/${hall.id}`)).body.error).toBe("fixed");
        expect((await agent.post(`/api/city/objects/${hall.id}/move`).send({x: 1, y: 1})).body.error).toBe(
            "not_movable",
        );
        const built = await agent.post("/api/city/objects").send({type: "town_hall", ...freeSpot(city, 2, 2), rot: 0});
        expect(built.body.error).toBe("locked");
    });

    it("builds the headquarters only once", async () => {
        const first = await agent
            .post("/api/city/objects")
            .send({type: "headquarters", ...freeSpot(city, 2, 2), rot: 0})
            .expect(201);
        const second = await agent
            .post("/api/city/objects")
            .send({type: "headquarters", ...freeSpot(first.body, 2, 2), rot: 0});
        expect(second.body.error).toBe("locked");
    });

    it("only builds on water as bridge", async () => {
        const occupancy = new Occupancy(city.objects);
        let water = null;
        for (let i = 0; i < GRID_SIZE * GRID_SIZE && water == null; i++) {
            const x = i % GRID_SIZE;
            const y = Math.floor(i / GRID_SIZE);
            if (isWater(city, x, y) && occupancy.get(x, y) == null) water = {x, y};
        }
        const park = await agent.post("/api/city/objects").send({type: "park", ...water});
        expect(park.body.error).toBe("water");
        const bridge = await agent
            .post("/api/city/objects")
            .send({type: "road", ...water})
            .expect(201);
        expect(bridge.body.money).toBeCloseTo(city.money - BUILDINGS.road.cost * BRIDGE_COST_FACTOR, 0);
    });

    it("demolishes with a refund and upgrades", async () => {
        const house = city.objects.find((o) => o.type === "residential");
        const upgraded = await agent.post(`/api/city/objects/${house.id}/upgrade`).expect(200);
        expect(upgraded.body.objects.find((o) => o.id === house.id).level).toBe(2);

        const spent = upgraded.body.objects.find((o) => o.id === house.id).spent;
        const res = await agent.delete(`/api/city/objects/${house.id}`).expect(200);
        expect(res.body.money).toBeCloseTo(upgraded.body.money + spent * DEMOLISH_REFUND, 0);
        await agent.delete(`/api/city/objects/${house.id}`).expect(404);
    });

    it("moves a building for a fee and can undo it", async () => {
        const spot = freeSpot(city);
        const built = await agent
            .post("/api/city/objects")
            .send({type: "kiosk", ...spot, rot: 0})
            .expect(201);
        const kiosk = built.body.objects.find((o) => o.type === "kiosk" && o.x === spot.x && o.y === spot.y);
        const target = freeSpot(built.body);
        const moved = await agent
            .post(`/api/city/objects/${kiosk.id}/move`)
            .send({...target, rot: 1})
            .expect(200);
        const after = moved.body.objects.find((o) => o.id === kiosk.id);
        expect([after.x, after.y, after.rot]).toEqual([target.x, target.y, 1]);
        expect(moved.body.money).toBeCloseTo(built.body.money - kiosk.spent * MOVE_FEE, 0);

        const road = city.objects.find((o) => o.type === "road");
        const blocked = await agent.post(`/api/city/objects/${kiosk.id}/move`).send({x: road.x, y: road.y});
        expect(blocked.body.error).toBe("occupied");
        const roadMove = await agent.post(`/api/city/objects/${road.id}/move`).send(target);
        expect(roadMove.body.error).toBe("not_movable");

        const undone = await agent.post("/api/city/undo").expect(200);
        expect(undone.body.objects.find((o) => o.id === kiosk.id).x).toBe(spot.x);
        expect(undone.body.money).toBeCloseTo(built.body.money, 0);
    });

    it("stops at the max level", async () => {
        const plant = city.objects.find((o) => o.type === "power_plant");
        await agent.post(`/api/city/objects/${plant.id}/upgrade`).expect(200);
        await agent.post(`/api/city/objects/${plant.id}/upgrade`).expect(200);
        const res = await agent.post(`/api/city/objects/${plant.id}/upgrade`).expect(409);
        expect(res.body.error).toBe("max_level");
    });

    it("undoes the last action within 10 seconds", async () => {
        const zone = city.objects.find((o) => o.type === "commercial");
        await agent.delete(`/api/city/objects/${zone.id}`).expect(200);
        const res = await agent.post("/api/city/undo").expect(200);
        expect(res.body.money).toBeCloseTo(city.money, 0);
        expect(res.body.objects.find((o) => o.id === zone.id)).toEqual(zone);
        await agent.post("/api/city/undo").expect(409);

        const spot = freeSpot(city);
        await agent
            .post("/api/city/objects")
            .send({type: "road", ...spot})
            .expect(201);
        vi.useFakeTimers({now: Date.now() + 11000, toFake: ["Date"]});
        await agent.post("/api/city/undo").expect(409);
        vi.useRealTimers();
    });
});
