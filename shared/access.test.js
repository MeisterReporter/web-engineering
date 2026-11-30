import {describe, expect, it} from "vitest";
import {accessibleBuildings, needsAccess} from "./access.js";

const make = (type, x, y) => ({type, x, y, rot: 0, level: 1});

describe("access", () => {
    it("only asks it of buildings people go to", () => {
        expect(needsAccess("residential")).toBe(true);
        expect(needsAccess("museum")).toBe(true);
        expect(needsAccess("bus_stop")).toBe(true);
        expect(needsAccess("power_plant")).toBe(false);
        expect(needsAccess("road")).toBe(false);
    });

    it("reaches buildings at a road or at footpaths that lead to a road", () => {
        const road = make("road", 5, 5);
        const atRoad = make("residential", 5, 6);
        const path = [make("footpath", 6, 5), make("footpath", 7, 5), make("footpath", 8, 5)];
        const atPath = make("kiosk", 8, 6);
        const lonelyPath = make("footpath", 20, 20);
        const atLonelyPath = make("kiosk", 20, 21);
        const alone = make("residential", 30, 30);
        const access = accessibleBuildings([road, atRoad, ...path, atPath, lonelyPath, atLonelyPath, alone]);
        expect(access.has(atRoad)).toBe(true);
        expect(access.has(atPath)).toBe(true);
        expect(access.has(atLonelyPath)).toBe(false);
        expect(access.has(alone)).toBe(false);
    });

    it("doesn't count a corner as touching", () => {
        const access = accessibleBuildings([make("road", 5, 5), make("residential", 6, 6)]);
        expect(access.size).toBe(0);
    });
});
