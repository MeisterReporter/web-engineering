import {describe, expect, it} from "vitest";
import {GRID_SIZE} from "./balancing.js";
import {checkPlacement, Occupancy} from "./grid.js";

// flat land with a river in the column x = 10
const field = {
    heights: new Array((GRID_SIZE + 1) * (GRID_SIZE + 1)).fill(20),
    water: Array.from({length: GRID_SIZE * GRID_SIZE}, (_, i) => (i % GRID_SIZE === 10 ? 1 : 0)),
};
const occupancy = new Occupancy([]);

describe("placement", () => {
    it("builds hydro power only next to water", () => {
        const place = (x) => checkPlacement({field, occupancy, type: "hydro_plant", x, y: 5, rot: 0}).error;
        expect(place(11)).toBe(null);
        expect(place(8)).toBe(null);
        expect(place(20)).toBe("needs_water");
        expect(place(10)).toBe("water");
        expect(checkPlacement({field, occupancy, type: "residential", x: 20, y: 5, rot: 0}).error).toBe(null);
    });

    it("lays cables under buildings and builds on cables, but not two cables in one cell", () => {
        const house = {id: 1, type: "residential", x: 30, y: 5, rot: 0, level: 1};
        const cable = {id: 2, type: "power_cable", x: 40, y: 5, rot: 0, level: 1};
        const taken = new Occupancy([house, cable]);
        const place = (type, x) => checkPlacement({field, occupancy: taken, type, x, y: 5, rot: 0}).error;
        expect(place("power_cable", 30)).toBe(null);
        expect(place("residential", 40)).toBe(null);
        expect(place("power_cable", 40)).toBe("occupied");
    });
});
