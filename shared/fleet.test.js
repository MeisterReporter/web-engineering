import {describe, expect, it} from "vitest";
import {GAME_MINUTES_PER_SECOND} from "./balancing.js";
import {Fleet, stopMinutes} from "./fleet.js";
import {catalogDesign} from "./vehicles.js";

const route = {
    segments: [
        [
            {x: 0, y: 0},
            {x: 30, y: 0},
        ],
        [
            {x: 30, y: 0},
            {x: 0, y: 0},
        ],
    ],
    lengths: [30, 30],
};

function line(vehicles, timetable) {
    const bus = {design: catalogDesign("catalog:citara"), cars: 1};
    return {id: 1, type: "bus", stops: [1, 2], route, timetable, vehicles: new Array(vehicles).fill(bus)};
}

/**
 * Counts how often a waiting vehicle starts a round.
 */
function departures(fleet, seconds) {
    let count = 0;
    let running = fleet.vehicles.map((v) => v.running);
    for (let t = 0; t < seconds; t += 0.25) {
        fleet.step(0.25, null);
        fleet.vehicles.forEach((v, i) => {
            if (v.running && !running[i]) count++;
        });
        running = fleet.vehicles.map((v) => v.running);
    }
    return count;
}

describe("fleet", () => {
    it("departs by the timetable", () => {
        const minutes = 60;
        const fleet = new Fleet({lines: [line(10, [{from: 0, interval: 5}])], startMinute: 0, warmup: false});
        const count = departures(fleet, minutes / GAME_MINUTES_PER_SECOND);
        expect(count).toBeGreaterThanOrEqual(11);
        expect(count).toBeLessThanOrEqual(13);
    });

    it("can't depart more often than the vehicles allow", () => {
        const fleet = new Fleet({lines: [line(1, [{from: 0, interval: 2}])], startMinute: 0, warmup: false});
        const many = departures(fleet, 120);
        const cycle = fleet.lines[0].cycle;
        expect(many).toBeLessThanOrEqual(Math.ceil(120 / cycle) + 1);
    });

    it("spreads the vehicles before the start", () => {
        const fleet = new Fleet({lines: [line(4, [{from: 0, interval: 5}])], startMinute: 8 * 60});
        expect(fleet.vehicles.filter((v) => v.running).length).toBeGreaterThan(0);
        expect(fleet.time).toBe(0);
    });
});

describe("stop times", () => {
    it("adds the driving time and the stops", () => {
        const route = {segments: [], lengths: [10, 20, 30]};
        const minutes = stopMinutes(route, 1);
        expect(minutes).toHaveLength(3);
        expect(minutes[0]).toBe(0);
        expect(minutes[2]).toBeGreaterThan(minutes[1]);
        expect(stopMinutes(route, 2)[2]).toBeLessThan(minutes[2]);
    });
});
