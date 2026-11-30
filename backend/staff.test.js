import {beforeEach, describe, expect, it} from "vitest";
import {createTestApp, loginAs} from "./testapp.js";
import {NEW_APPLICANTS_COST} from "../shared/staff.js";

describe("staff api", () => {
    let agent, db;

    beforeEach(async () => {
        const test = createTestApp();
        db = test.db;
        agent = await loginAs(test.app, db, "anna");
        await agent.post("/api/city").send({lat: 52.52, lon: 13.4});
        db.prepare("UPDATE cities SET money = 100000").run();
    });

    it("starts with drivers for the first buses and hires from the job board", async () => {
        const start = (await agent.get("/api/city/staff").expect(200)).body;
        expect(start.staff.filter((p) => p.role === "bus_driver")).toHaveLength(2);
        const applicant = start.applicants.find((a) => a.role === "train_driver");
        const hired = await agent.post("/api/city/staff/hire").send({key: applicant.key}).expect(201);
        expect(hired.body.staffState.staff.some((p) => p.name === applicant.name)).toBe(true);
        expect(hired.body.staffState.applicants.some((a) => a.key === applicant.key)).toBe(false);
        expect(hired.body.rates.upkeep).toBeGreaterThan(0);
        // hotel staff needs a hotel to work at
        const cleaner = start.applicants.find((a) => a.role === "cleaning");
        await agent.post("/api/city/staff/hire").send({key: cleaner.key}).expect(400);
    });

    it("fires people and renews the board for a fee", async () => {
        const start = (await agent.get("/api/city/staff").expect(200)).body;
        const fired = await agent.delete(`/api/city/staff/${start.staff[0].id}`).expect(200);
        expect(fired.body.staffState.staff).toHaveLength(start.staff.length - 1);
        const before = fired.body.money;
        const renewed = await agent.post("/api/city/staff/applicants").expect(200);
        expect(renewed.body.money).toBeCloseTo(before - NEW_APPLICANTS_COST, -1);
        expect(renewed.body.staffState.applicants[0].name).not.toBe(start.applicants[0].name);
    });
});
