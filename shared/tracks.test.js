import {describe, expect, it} from "vitest";
import {planLine} from "./lines.js";
import {curveGeometry, roundCorners} from "./tracks.js";

let nextId = 1;
const make = (type, x, y, rot = 0) => ({id: nextId++, type, x, y, rot, level: 1});

describe("tracks", () => {
    it("places the ends of a curve by its rotation", () => {
        const curve = make("road_curve_2", 10, 10);
        expect(curveGeometry(curve).ends).toEqual([
            {x: 9, y: 11},
            {x: 11, y: 9},
        ]);
        // a quarter turn clockwise: from the north into the first column, out to the east in the last row
        expect(curveGeometry({...curve, rot: 1}).ends).toEqual([
            {x: 10, y: 9},
            {x: 12, y: 11},
        ]);
        const {points} = curveGeometry(make("rail_curve_3", 0, 0));
        // all points lie on the circle around the corner
        for (const p of points) expect(Math.hypot(p.x, p.y)).toBeCloseTo(2.5);
    });

    it("drives through a curve from one end to the other", () => {
        // road from the west into the curve, out to the north
        const objects = [make("bus_stop", 5, 11), make("road", 6, 11), make("road", 7, 11), make("road", 8, 11)];
        objects.push(make("road_curve_2", 9, 10), make("road", 10, 9), make("bus_stop", 10, 8));
        const [a, , , , , , b] = objects;
        const {error, route} = planLine(objects, "bus", [a.id, b.id]);
        expect(error).toBe(null);
        const way = route.segments[0];
        // the vehicle passes the middle of the arc
        expect(way.some((p) => Math.abs(Math.hypot(p.x - 9, p.y - 10) - 1.5) < 0.01)).toBe(true);

        // entering at the side is not possible
        const side = [make("bus_stop", 9, 13), make("road", 9, 12)];
        const blocked = [...objects.slice(4, 7), ...side];
        expect(planLine(blocked, "bus", [side[0].id, b.id]).error).toBe("not_connected");
    });

    it("rounds the corners of a way", () => {
        const points = roundCorners([
            {x: 0.5, y: 0.5},
            {x: 1.5, y: 0.5},
            {x: 1.5, y: 1.5},
        ]);
        expect(points[0]).toEqual({x: 0.5, y: 0.5});
        expect(points.at(-1)).toEqual({x: 1.5, y: 1.5});
        expect(points.length).toBeGreaterThan(3);
        // no point is the corner itself any more
        expect(points.some((p) => p.x === 1.5 && p.y === 0.5)).toBe(false);
        for (const p of points.slice(1, -1)) expect(Math.hypot(p.x - 1, p.y - 1)).toBeCloseTo(0.5);
    });
});
