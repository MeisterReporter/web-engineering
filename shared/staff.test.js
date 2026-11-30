import {describe, expect, it} from "vitest";
import {createRandom} from "./random.js";
import {applicants, createPerson, ROLES, staffing} from "./staff.js";
import {catalogDesign} from "./vehicles.js";

const capacity = () => 60;
const bus = (id) => ({id, line_id: 1, design: catalogDesign("catalog:citara"), cars: 1});

describe("staff", () => {
    it("has the same applicants until the board is renewed, hired ones are gone", () => {
        const first = applicants(42, 0);
        expect(applicants(42, 0)).toEqual(first);
        expect(applicants(42, 1)).not.toEqual(first);
        const taken = applicants(42, 0, [first[0].key]);
        expect(taken).toHaveLength(first.length - 1);
        expect(first.map((a) => a.role)).toContain("cleaning");
    });

    it("lets better people want more money", () => {
        const random = createRandom(7);
        const people = Array.from({length: 200}, () => createPerson(random, "bus_driver"));
        const skill = (p) => Object.values(p.skills).reduce((a, b) => a + b, 0);
        people.sort((a, b) => skill(a) - skill(b));
        const wage = (list) => list.reduce((sum, p) => sum + p.wage, 0) / list.length;
        expect(wage(people.slice(-50))).toBeGreaterThan(wage(people.slice(0, 50)));
        expect(Object.keys(people[0].skills)).toEqual(ROLES.bus_driver.skills);
    });

    it("leaves buses without a driver standing and hotels without staff dirty", () => {
        const random = createRandom(3);
        const driver = {...createPerson(random, "bus_driver"), skills: {punctuality: 1, safety: 1, friendliness: 1}};
        const vehicles = [bus(1), bus(2)];
        const one = staffing([driver], [], vehicles, capacity);
        expect(one.standing.has(vehicles[1])).toBe(true);
        expect(one.standing.size).toBe(1);
        expect(one.crews.bus.friendliness).toBe(1);
        expect(one.wages).toBeCloseTo(driver.wage);

        const hotel = {id: 9, type: "hotel", level: 1};
        const cleaner = {
            ...createPerson(random, "cleaning"),
            place_id: 9,
            skills: {thoroughness: 0.9, speed: 0.5, friendliness: 0.5},
        };
        const without = staffing([], [hotel], [], capacity).service[9];
        const withCleaner = staffing([cleaner], [hotel], [], capacity).service[9];
        expect(withCleaner.cleanliness).toBeGreaterThan(without.cleanliness);
    });
});
