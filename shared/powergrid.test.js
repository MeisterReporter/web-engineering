import {describe, expect, it} from "vitest";
import {PowerGrid} from "./powergrid.js";
import {catalogDesign} from "./vehicles.js";

let nextId = 1;
const make = (type, x, y, level = 1) => ({id: nextId++, type, x, y, rot: 0, level});

describe("power grid", () => {
    it("connects what touches, a cable can lie under a line", () => {
        const plant = make("wind_turbine", 0, 0);
        const line = [1, 2, 3].map((x) => make("power_line", x, 0));
        const cable = make("power_cable", 3, 0);
        const substation = make("substation", 4, 0);
        const grid = new PowerGrid([plant, ...line, cable, substation]);
        expect(grid.connected(plant)).toBe(true);
        expect(grid.networkOf.get(substation)).toBe(grid.networkOf.get(plant));

        const gap = new PowerGrid([plant, line[0], substation]);
        expect(gap.connected(plant)).toBe(false);
    });

    it("supplies the buildings in reach of a substation with power", () => {
        const plant = make("power_plant", 0, 0);
        const near = make("residential", 4, 0);
        const far = make("residential", 30, 0);
        expect(new PowerGrid([plant, near, far]).supplied(near)).toBe(true);
        expect(new PowerGrid([plant, near, far]).supplied(far)).toBe(false);

        const wires = [];
        for (let x = 2; x < 28; x++) wires.push(make("power_line", x, 0));
        const substation = make("substation", 28, 0);
        expect(new PowerGrid([plant, ...wires, substation, far]).supplied(far)).toBe(true);
        // without a plant in its grid the substation has nothing to give
        expect(new PowerGrid([substation, far]).supplied(far)).toBe(false);
        // the park needs no power at all
        expect(new PowerGrid([]).supplied(make("park", 5, 5))).toBe(true);
    });

    it("lets electric buses only drive when their depot has power", () => {
        const stops = [make("bus_stop", 0, 5), make("bus_stop", 6, 5)];
        const roads = [1, 2, 3, 4, 5].map((x) => make("road", x, 5));
        const line = {id: 1, type: "bus", stops: stops.map((s) => s.id)};
        const depot = make("bus_depot", 10, 10);
        const objects = [...stops, ...roads, depot];
        const electric = catalogDesign("catalog:ecitara");
        expect(new PowerGrid(objects).problem(objects, line, electric)).toBe("no_depot_power");
        expect(new PowerGrid(objects).problem(objects, line, catalogDesign("catalog:citara"))).toBe(null);

        const powered = [...objects, make("power_plant", 12, 10)];
        const grid = new PowerGrid(powered);
        expect(grid.problem(powered, line, electric)).toBe(null);
        const vehicle = {line_id: 1, design: electric};
        expect(new PowerGrid(objects).standing(objects, [line], [vehicle]).has(vehicle)).toBe(true);
        expect(grid.standing(powered, [line], [vehicle]).size).toBe(0);
    });
});
