import {describe, expect, it} from "vitest";
import {freeDepotSlots, planLine, routePoint} from "./lines.js";

let nextId = 1;
const make = (type, x, y, rot = 0) => ({id: nextId++, type, x, y, rot, level: 1});

describe("lines", () => {
    const objects = [];
    for (let x = 2; x <= 10; x++) objects.push(make("road", x, 5));
    const a = make("bus_stop", 1, 5);
    const b = make("bus_stop", 11, 5);
    const lonely = make("bus_stop", 20, 20);
    const station = make("train_station", 30, 30);
    objects.push(a, b, lonely, station);

    it("finds the way over the roads", () => {
        const {error, route} = planLine(objects, "bus", [a.id, b.id]);
        expect(error).toBe(null);
        expect(route.segments).toHaveLength(2);
        expect(route.lengths[0]).toBeCloseTo(10);
    });

    it("rejects unconnected or wrong stations", () => {
        expect(planLine(objects, "bus", [a.id, lonely.id]).error).toBe("not_connected");
        expect(planLine(objects, "bus", [a.id, station.id]).error).toBe("wrong_station");
        expect(planLine(objects, "bus", [a.id]).error).toBe("too_few_stops");
        expect(planLine(objects, "bus", [a.id, a.id]).error).toBe("duplicate_stop");
    });

    it("lets planes fly directly", () => {
        const one = make("airport", 0, 40);
        const two = make("airport", 40, 40);
        const {error, route} = planLine([one, two], "plane", [one.id, two.id]);
        expect(error).toBe(null);
        expect(route.lengths[0]).toBe(40);
    });

    it("counts depot slots", () => {
        const depot = make("bus_depot", 40, 0);
        expect(freeDepotSlots([depot], [], "bus")).toBe(6);
        expect(freeDepotSlots([depot], [{type: "bus"}, {type: "train"}], "bus")).toBe(5);
        expect(freeDepotSlots([], [], "train")).toBe(0);
    });
});

describe("routePoint", () => {
    const route = {
        segments: [
            [
                {x: 0, y: 0},
                {x: 10, y: 0},
            ],
            [
                {x: 10, y: 0},
                {x: 0, y: 0},
            ],
        ],
        lengths: [10, 10],
    };

    it("walks along the segments and wraps around", () => {
        expect(routePoint(route, 5)).toMatchObject({x: 5, y: 0, segment: 0});
        expect(routePoint(route, 15)).toMatchObject({x: 5, y: 0, segment: 1});
        expect(routePoint(route, 25)).toMatchObject({x: 5, y: 0, segment: 0});
    });
});
