import {describe, expect, it} from "vitest";
import {GRID_SIZE} from "./balancing.js";
import {pollutionGrid} from "./pollution.js";
import {catalogDesign} from "./vehicles.js";

const at = (grid, x, y) => grid[y * GRID_SIZE + x];

describe("pollution", () => {
    it("is worst next to a power plant and gone far away", () => {
        const grid = pollutionGrid([{type: "power_plant", x: 20, y: 20, rot: 0, level: 1}], [], []);
        expect(at(grid, 21, 21)).toBeGreaterThan(0.5);
        expect(at(grid, 24, 21)).toBeLessThan(at(grid, 21, 21));
        expect(at(grid, 40, 40)).toBe(0);
    });

    it("follows the roads of diesel buses, electric ones are clean", () => {
        const objects = [];
        for (let x = 1; x <= 8; x++) objects.push({id: 100 + x, type: "road", x, y: 5, rot: 0, level: 1});
        objects.push({id: 1, type: "bus_stop", x: 0, y: 5, rot: 0, level: 1});
        objects.push({id: 2, type: "bus_stop", x: 9, y: 5, rot: 0, level: 1});
        const lines = [{id: 1, type: "bus", stops: [1, 2]}];
        const diesel = Array.from({length: 4}, () => ({line_id: 1, design: catalogDesign("catalog:citara")}));
        const electric = diesel.map((v) => ({...v, design: catalogDesign("catalog:ecitara")}));

        const dirty = pollutionGrid(objects, lines, diesel);
        expect(at(dirty, 4, 5)).toBeGreaterThan(0);
        expect(at(dirty, 4, 20)).toBe(0);
        expect(at(pollutionGrid(objects, lines, electric), 4, 5)).toBe(0);
    });
});
