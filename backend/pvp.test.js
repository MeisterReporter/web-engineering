import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {DEFENSE_MONEY, GRID_SIZE, PVP_LOSS_RATING, PVP_WIN_MONEY, PVP_WIN_RATING} from "../shared/balancing.js";
import {isWater} from "../shared/terrain.js";

function landCells(heights, count) {
    const cells = [];
    for (let y = 5; y < GRID_SIZE && cells.length < count; y += 7) {
        for (let x = 20; x < GRID_SIZE && cells.length < count; x += 9) {
            if (!isWater(heights, x, y)) cells.push({x, y});
        }
    }
    return cells;
}

/**
 * Impatient business travellers, a generated city without train or airport can't handle them.
 */
function bigAttack(heights) {
    return landCells(heights, 6).map((cell, i) => ({tick: i * 8, type: "business", count: 25, ...cell}));
}

describe("pvp api", () => {
    let app, db, anna, bert;

    beforeEach(async () => {
        ({app, db} = createTestApp());
        anna = await loginAs(app, db, "anna");
        bert = await loginAs(app, db, "bert");
        await anna.post("/api/city").send({lat: 52.52, lon: 13.4}).expect(201);
    });

    it("needs another player with a city", async () => {
        const res = await anna.post("/api/pvp/opponent").expect(404);
        expect(res.body.error).toBe("no_opponent");
        await bert.post("/api/pvp/opponent").expect(404);
    });

    it("never picks the player itself and not the same city twice in a row", async () => {
        await bert.post("/api/city").send({lat: 48.1, lon: 11.5}).expect(201);
        const res = await anna.post("/api/pvp/opponent").expect(201);
        expect(res.body.opponent.username).toBe("bert");
        expect(res.body.city.objects.length).toBeGreaterThan(0);

        const again = await anna.post("/api/pvp/opponent").expect(404);
        expect(again.body.error).toBe("no_opponent");
    });

    it("rewards a successful attack and logs it for the defender", async () => {
        await bert.post("/api/city").send({lat: 48.1, lon: 11.5}).expect(201);
        const attack = (await anna.post("/api/pvp/opponent")).body;
        const moneyBefore = (await anna.get("/api/city")).body.money;

        const res = await anna
            .post(`/api/pvp/${attack.id}/finish`)
            .send({inputs: bigAttack(attack.city.heights)})
            .expect(200);
        expect(res.body.defenderWon).toBe(false);
        expect(res.body.attackerRating).toBe(PVP_WIN_RATING);

        expect((await anna.get("/api/me")).body.rating).toBe(1000 + PVP_WIN_RATING);
        expect((await anna.get("/api/city")).body.money).toBeGreaterThan(moneyBefore + PVP_WIN_MONEY - 10);

        const log = (await bert.get("/api/pvp/log").expect(200)).body;
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({attacker: "anna", defended: false, money: 0});

        const stats = (await anna.get("/api/me/stats").expect(200)).body;
        expect(stats).toMatchObject({tests: 1, wins: 1, losses: 0});
    });

    it("pays the defender when the attack fails", async () => {
        await bert.post("/api/city").send({lat: 48.1, lon: 11.5}).expect(201);
        const attack = (await anna.post("/api/pvp/opponent")).body;
        const bertMoney = (await bert.get("/api/city")).body.money;

        const res = await anna.post(`/api/pvp/${attack.id}/finish`).send({inputs: []}).expect(200);
        expect(res.body.defenderWon).toBe(true);
        expect((await anna.get("/api/me")).body.rating).toBe(1000 - PVP_LOSS_RATING);
        expect((await bert.get("/api/city")).body.money).toBeCloseTo(bertMoney + DEFENSE_MONEY, -1);

        const log = (await bert.get("/api/pvp/log")).body;
        expect(log[0]).toMatchObject({defended: true, money: DEFENSE_MONEY});
        const stats = (await bert.get("/api/me/stats")).body;
        expect(stats).toMatchObject({tests: 1, wins: 1});
    });

    it("does not change the defender city", async () => {
        await bert.post("/api/city").send({lat: 48.1, lon: 11.5}).expect(201);
        const before = (await bert.get("/api/city")).body.objects;
        const attack = (await anna.post("/api/pvp/opponent")).body;
        await anna
            .post(`/api/pvp/${attack.id}/finish`)
            .send({inputs: bigAttack(attack.city.heights)})
            .expect(200);
        expect((await bert.get("/api/city")).body.objects).toEqual(before);
    });

    it("only lets the attacker finish the attack", async () => {
        await bert.post("/api/city").send({lat: 48.1, lon: 11.5}).expect(201);
        const attack = (await anna.post("/api/pvp/opponent")).body;
        await bert.post(`/api/pvp/${attack.id}/finish`).send({inputs: []}).expect(404);
    });
});

describe("leaderboard api", () => {
    it("lists the players by rating with the own position", async () => {
        const {app, db} = createTestApp();
        const anna = await loginAs(app, db, "anna");
        await loginAs(app, db, "bert");
        db.prepare("UPDATE users SET rating = 1200 WHERE username = 'bert'").run();
        const res = await anna.get("/api/leaderboard").expect(200);
        expect(res.body.top.map((u) => u.username)).toEqual(["bert", "anna"]);
        expect(res.body.top[1].own).toBe(true);
        expect(res.body.own.rank).toBe(2);
    });
});
