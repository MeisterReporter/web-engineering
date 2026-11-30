import {describe, expect, it} from "vitest";
import {GRID_SIZE, PASSENGER_BUDGET} from "./balancing.js";
import {generateCity} from "./citygen.js";
import {Occupancy} from "./grid.js";
import {inputCost, runSimulation, Simulation, TEST_TICKS, validateInputs} from "./simulation.js";
import {catalogDesign} from "./vehicles.js";

const heights = [];
for (let y = 0; y <= GRID_SIZE; y++) {
    for (let x = 0; x <= GRID_SIZE; x++) {
        heights.push(30 + Math.sin(x / 9) * 3 + Math.cos(y / 11) * 2);
    }
}
const objects = generateCity({heights}, 42).map((o, i) => ({...o, id: i + 1, level: 1}));
const city = {heights, objects, lines: [], vehicles: []};

const RUSH_HOUR = 8 * 60;

const corners = [
    {x: 5, y: 5},
    {x: 58, y: 8},
    {x: 10, y: 55},
    {x: 50, y: 50},
];

function groups(type, count, amount) {
    const inputs = [];
    for (let i = 0; i < amount; i++) {
        inputs.push({tick: i * 8, type, count, ...corners[i % corners.length]});
    }
    return inputs;
}

/**
 * The same city with bus stops along the roads and three bus lines.
 */
function cityWithBuses() {
    const occupancy = new Occupancy(objects);
    const free = [];
    for (const road of objects.filter((o) => o.type === "road")) {
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            const cell = {x: road.x + dx, y: road.y + dy};
            if (
                cell.x >= 0 &&
                cell.y >= 0 &&
                cell.x < GRID_SIZE &&
                cell.y < GRID_SIZE &&
                !occupancy.get(cell.x, cell.y)
            ) {
                free.push(cell);
            }
        }
    }
    const stops = [];
    const step = Math.floor(free.length / 10);
    for (let i = 0; stops.length < 10; i += step) {
        const stop = {id: 1000 + stops.length, type: "bus_stop", rot: 0, level: 1, ...free[i]};
        occupancy.add(stop);
        stops.push(stop);
    }
    const lines = [];
    const vehicles = [];
    for (let l = 0; l < 3; l++) {
        lines.push({
            id: l + 1,
            type: "bus",
            stops: [stops[l * 3].id, stops[l * 3 + 1].id, stops[l * 3 + 2].id, stops[9].id],
        });
        for (let k = 0; k < 4; k++) {
            vehicles.push({line_id: l + 1, type: "bus", design: catalogDesign("catalog:citara"), cars: 1});
        }
    }
    return {heights, objects: [...objects, ...stops], lines, vehicles};
}

describe("simulation", () => {
    it("gives the same result for the same seed and inputs", () => {
        const inputs = groups("commuter", 50, 6);
        const a = runSimulation({city, seed: 123, inputs});
        const b = runSimulation({city, seed: 123, inputs});
        expect(a).toEqual(b);
        expect(a.spawned).toBe(300);
    });

    it("gives the same result when stepped like in the browser", () => {
        const inputs = groups("tourist", 25, 4);
        const simulation = new Simulation({city, seed: 5});
        while (!simulation.done) {
            // groups are added right when their tick comes, like the clicks during a test
            for (const input of inputs.filter((i) => i.tick === simulation.tick)) simulation.addGroup(input);
            simulation.step();
        }
        expect(simulation.result).toEqual(runSimulation({city, seed: 5, inputs}));
    });

    it("lets the defender win without passengers", () => {
        const result = runSimulation({city, seed: 1, inputs: []});
        expect(result.defenderWon).toBe(true);
        expect(result.ticks).toBe(TEST_TICKS);
        expect(result.health).toBe(1);
    });

    it("lets a big attack win against a city without public transport", () => {
        const result = runSimulation({city, seed: 7, inputs: groups("commuter", 50, 12)});
        expect(result.defenderWon).toBe(false);
        expect(result.ticks).toBeLessThan(TEST_TICKS);
    });

    it("does a lot better with bus lines", () => {
        const inputs = groups("commuter", 50, 10);
        const without = runSimulation({city, seed: 7, inputs, startMinute: RUSH_HOUR});
        const result = runSimulation({city: cityWithBuses(), seed: 7, inputs, startMinute: RUSH_HOUR});
        expect(result.defenderWon).toBe(true);
        expect(result.health).toBeGreaterThan(without.health);
    });

    it("records the health once per second", () => {
        const result = runSimulation({city, seed: 3, inputs: groups("fans", 50, 2)});
        expect(result.history).toHaveLength(Math.ceil(result.ticks / 4));
        expect(result.history[0]).toBe(1);
    });
});

describe("validateInputs", () => {
    it("accepts valid groups", () => {
        expect(validateInputs(groups("commuter", 50, 12), city)).toBe(null);
        expect(inputCost(groups("commuter", 50, 12))).toBe(PASSENGER_BUDGET);
    });

    it("rejects too many passengers and broken groups", () => {
        expect(validateInputs(groups("commuter", 50, 13), city)).toBe("over_budget");
        expect(validateInputs([{tick: 0, type: "alien", x: 1, y: 1, count: 10}], city)).toBe("invalid_inputs");
        expect(validateInputs([{tick: 0, type: "commuter", x: 1, y: 1, count: 11}], city)).toBe("invalid_inputs");
        expect(validateInputs([{tick: TEST_TICKS, type: "commuter", x: 1, y: 1, count: 10}], city)).toBe(
            "invalid_inputs",
        );
        const unsorted = [
            {tick: 10, type: "commuter", x: 1, y: 1, count: 10},
            {tick: 5, type: "commuter", x: 1, y: 1, count: 10},
        ];
        expect(validateInputs(unsorted, city)).toBe("invalid_inputs");
    });
});
