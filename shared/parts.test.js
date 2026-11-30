import {describe, expect, it} from "vitest";
import {START_YEAR} from "./balancing.js";
import {buildProblem, buildRequirements, buildStats, checkParts, partsDrive, partsUnit, starterParts} from "./parts.js";
import {labOptions} from "./research.js";
import {assembleVehicle, vehicleCapacity, vehicleStats} from "./vehicles.js";

const YEAR = START_YEAR + 30;
const noBonus = {speed: 0, consumption: 0, buildCost: 0, buildTime: 0};
const all = (type) => ({parts: new Set(starterParts(type).map((p) => p.part)), stacking: false});

describe("vehicle builder", () => {
    for (const type of ["bus", "train", "plane"]) {
        it(`builds a ${type} that drives from the starter parts`, () => {
            const parts = starterParts(type);
            expect(checkParts(type, parts)).toBe(true);
            const missing = buildRequirements(type, parts).filter((r) => !r.ok);
            expect(missing).toEqual([]);
            expect(buildProblem({type, parts}, all(type), YEAR)).toBe(null);
            const stats = buildStats(type, parts, noBonus, YEAR);
            expect(stats.capacity).toBeGreaterThan(0);
            expect(stats.maxSpeed).toBeGreaterThan(0);
        });
    }

    it("needs four wheels on the ground, a cab, a door and an engine for a bus", () => {
        const parts = starterParts("bus");
        const without = (part) => parts.filter((p) => p.part !== part);
        const failed = (list) =>
            buildRequirements("bus", list)
                .filter((r) => !r.ok)
                .map((r) => r.key);
        expect(failed(without("bus_wheel"))).toContain("wheels");
        expect(failed(without("diesel_engine"))).toContain("drive");
        expect(failed(without("bus_door"))).toContain("door");
        expect(failed(without("bus_cab_1"))).toContain("cab");
        // a wheel in the air doesn't count, seats outside of the bus neither
        const flying = parts.map((p) => (p.part === "bus_wheel" ? {...p, z: 0.3} : p));
        expect(failed(flying)).toContain("wheels");
        const outside = [...parts, {part: "bus_seats", x: 0, y: 1.5, z: 0.05, rot: 0}];
        expect(failed(outside)).toContain("inside");
    });

    it("gets its drive from the parts and is faster with more power", () => {
        const parts = starterParts("bus");
        expect(partsDrive("bus", parts)).toBe("diesel");
        const electric = [
            ...parts.filter((p) => p.part !== "diesel_engine"),
            {part: "electric_motor", x: 0, y: -0.28, z: 0.04, rot: 0},
            {part: "bus_battery", x: 0, y: 0, z: 0.31, rot: 0},
        ];
        expect(partsDrive("bus", electric)).toBe("electric");
        const strong = [...parts, {part: "diesel_engine", x: 0, y: -0.2, z: 0.04, rot: 0}];
        expect(buildStats("bus", strong, noBonus, YEAR).maxSpeed).toBeGreaterThanOrEqual(
            buildStats("bus", parts, noBonus, YEAR).maxSpeed,
        );
        expect(buildProblem({type: "bus", parts: electric}, all("bus"), YEAR)).toBe("requires_research");
    });

    it("is drawn and counted like every other vehicle", () => {
        const design = {
            type: "train",
            parts: starterParts("train"),
            price: 1000,
            maxSpeed: 120,
            consumption: 3,
            drive: "diesel",
        };
        const units = assembleVehicle(design, 3);
        expect(units).toHaveLength(3);
        expect(units[0].length).toBeCloseTo(partsUnit(design.parts).length);
        // every car has the same places
        expect(vehicleCapacity(design, 3) / 3).toBe(vehicleCapacity(design, 2) / 2);
        expect(vehicleStats(design, 2).capacity).toBeGreaterThan(0);
        expect(labOptions("bus", new Set(["bus_body"])).parts.has("bus_wheel")).toBe(true);
    });
});
