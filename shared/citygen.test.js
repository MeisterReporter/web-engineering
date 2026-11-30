import {describe, expect, it} from "vitest";
import {GRID_SIZE} from "./balancing.js";
import {generateCity} from "./citygen.js";
import {isUnderground, Occupancy} from "./grid.js";
import {PowerGrid} from "./powergrid.js";

function field(heightAt) {
    const heights = [];
    for (let y = 0; y <= GRID_SIZE; y++) {
        for (let x = 0; x <= GRID_SIZE; x++) {
            heights.push(heightAt(x, y));
        }
    }
    return {heights};
}

const hills = field((x, y) => 30 + Math.sin(x / 5) * 4 + Math.cos(y / 7) * 3);
// sea on the left side
const coast = field((x) => (x < 20 ? -5 : 10 + x * 0.2));

describe("generateCity", () => {
    it("is deterministic", () => {
        expect(generateCity(hills, 1234)).toEqual(generateCity(hills, 1234));
        expect(generateCity(hills, 1234)).not.toEqual(generateCity(hills, 4321));
    });

    it("builds roads, zones and one power plant without overlaps", () => {
        const objects = generateCity(hills, 99);
        const types = objects.map((o) => o.type);
        expect(types.filter((t) => t === "road").length).toBeGreaterThan(20);
        expect(types.filter((t) => t === "residential").length).toBeGreaterThan(5);
        expect(types.filter((t) => t === "commercial").length).toBeGreaterThan(0);
        expect(types.filter((t) => t === "power_plant")).toHaveLength(1);
        expect(types.filter((t) => t === "town_hall")).toHaveLength(1);
        expect(types).not.toContain("bus_stop");

        const occupancy = new Occupancy();
        for (const object of objects) {
            const taken = isUnderground(object.type)
                ? occupancy.under(object.x, object.y)
                : occupancy.get(object.x, object.y);
            expect(taken).toBe(null);
            occupancy.add(object);
        }
    });

    it("supplies all generated zones through a substation connected to the plant", () => {
        const objects = generateCity(hills, 7);
        const grid = new PowerGrid(objects);
        const substation = objects.find((o) => o.type === "substation");
        expect(substation).toBeDefined();
        expect(objects.some((o) => o.type === "power_cable")).toBe(true);
        expect(grid.networkOf.get(substation).production).toBeGreaterThan(0);
        const zones = objects.filter((o) => o.type === "residential" || o.type === "commercial");
        for (const zone of zones) {
            expect(grid.supplied(zone)).toBe(true);
        }
    });

    it("does not build on water", () => {
        const objects = generateCity(coast, 5);
        expect(objects.length).toBeGreaterThan(0);
        for (const object of objects) {
            expect(object.x).toBeGreaterThanOrEqual(20);
        }
    });
});
