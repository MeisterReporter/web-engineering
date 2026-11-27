import {describe, expect, it} from "vitest";
import {MAX_OFFLINE_HOURS} from "./balancing.js";
import {accrue, cityRates} from "./economy.js";

const MINUTE = 60000;

describe("economy", () => {
    const plant = {type: "power_plant", x: 0, y: 0, rot: 0, level: 1};
    const house = {type: "residential", x: 3, y: 0, rot: 0, level: 1};
    const farHouse = {type: "residential", x: 60, y: 60, rot: 0, level: 1};

    it("only pays income for supplied buildings", () => {
        const supplied = cityRates([plant, house]);
        const unsupplied = cityRates([plant, farHouse]);
        expect(supplied.income).toBeGreaterThan(0);
        expect(unsupplied.income).toBe(0);
        expect(unsupplied.upkeep).toBe(supplied.upkeep);
    });

    it("adds vehicles", () => {
        const rates = cityRates([], [{type: "bus"}]);
        expect(rates.income).toBeGreaterThan(0);
        expect(rates.upkeep).toBeGreaterThan(0);
    });

    it("accrues money over time", () => {
        expect(accrue(100, 0, 10 * MINUTE, {income: 5, upkeep: 2})).toBe(130);
        expect(accrue(100, 0, 10 * MINUTE, {income: 0, upkeep: 20})).toBe(0);
    });

    it("caps the offline time", () => {
        const hour = 60 * MINUTE;
        const capped = accrue(0, 0, (MAX_OFFLINE_HOURS + 10) * hour, {income: 1, upkeep: 0});
        expect(capped).toBe(MAX_OFFLINE_HOURS * 60);
    });
});
