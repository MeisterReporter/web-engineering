import {describe, expect, it} from "vitest";
import {crowding, GAP, octilinear, offsetPath, schematic, snapStations} from "./schematic.js";

const angle = (p, q) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;

describe("network plan", () => {
    it("only draws ways horizontal, vertical or at 45 degrees", () => {
        for (const [a, b] of [
            [
                {x: 0, y: 0},
                {x: 7, y: 3},
            ],
            [
                {x: 2, y: 9},
                {x: 0, y: 0},
            ],
            [
                {x: 0, y: 0},
                {x: 5, y: 0},
            ],
            [
                {x: 0, y: 0},
                {x: 4, y: 4},
            ],
        ]) {
            const points = octilinear(a, b);
            expect(points.at(-1)).toEqual(b);
            for (let i = 1; i < points.length; i++) expect(Math.abs(angle(points[i - 1], points[i])) % 45).toBe(0);
        }
    });

    it("gives every station its own place", () => {
        const places = snapStations(
            new Map([
                [1, {x: 10, y: 10}],
                [2, {x: 10.4, y: 10.2}],
                [3, {x: 30, y: 4}],
            ]),
        );
        const keys = [...places.values()].map((p) => `${p.x},${p.y}`);
        expect(new Set(keys).size).toBe(3);
    });

    it("puts lines on the same way next to each other", () => {
        const points = new Map([
            [1, {x: 0, y: 0}],
            [2, {x: 20, y: 0}],
            [3, {x: 20, y: 20}],
        ]);
        const plan = schematic(points, [{stops: [1, 2, 3]}, {stops: [1, 2]}]);
        expect(plan.stations.get(1).lines).toEqual([0, 1]);
        const [first, second] = plan.paths;
        // on the shared way from 1 to 2 they are GAP apart
        expect(Math.abs(first.points[0].y - second.points[0].y)).toBeCloseTo(GAP);
        expect(
            offsetPath(
                [
                    {x: 0, y: 0},
                    {x: 4, y: 0},
                ],
                1,
            )[0].y,
        ).toBeCloseTo(1);
    });

    it("keeps the ways of a station apart", () => {
        // one way leaves the middle station to the right, the other one down, before they had gone on
        // side by side at 45 degrees
        const points = new Map([
            [1, {x: 45, y: 27}],
            [2, {x: 9, y: 23}],
            [3, {x: 15, y: 32}],
        ]);
        const plan = schematic(points, [{stops: [1, 2, 3]}]);
        const [path] = plan.paths;
        const middle = path.points.findIndex((p) => p.x === 5 && p.y === 12);
        const ways = [path.points.slice(0, middle + 1), path.points.slice(middle)];
        expect(crowding(ways[0], [ways[1]])).toBe(0);
    });
});
