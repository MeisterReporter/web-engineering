import {describe, expect, it} from "vitest";
import {MAX_OFFLINE_HOURS, START_YEAR} from "./balancing.js";
import {accrue, cityRates, lineRates} from "./economy.js";
import {catalogDesign} from "./vehicles.js";

const MINUTE = 60000;

describe("economy", () => {
    const plant = {type: "power_plant", x: 0, y: 0, rot: 0, level: 1};
    const house = {type: "residential", x: 3, y: 0, rot: 0, level: 1};
    const farHouse = {type: "residential", x: 60, y: 60, rot: 0, level: 1};

    it("only pays income for supplied buildings that people can walk to", () => {
        const street = {type: "road", x: 3, y: 1, rot: 0, level: 1};
        const farStreet = {type: "road", x: 60, y: 61, rot: 0, level: 1};
        const supplied = cityRates([plant, house, street]);
        const unsupplied = cityRates([plant, farHouse, farStreet]);
        expect(supplied.income).toBeGreaterThan(0);
        expect(unsupplied.income).toBe(0);
        expect(unsupplied.upkeep).toBe(supplied.upkeep);
        // without a way to it the house brings nothing either
        expect(cityRates([plant, house]).income).toBe(0);
    });

    const objects = [plant, house];
    for (let x = 1; x <= 8; x++) {
        objects.push({id: 100 + x, type: "road", x, y: 5, rot: 0, level: 1});
        objects.push({id: 200 + x, type: "commercial", x, y: 4, rot: 0, level: 1});
    }
    objects.push({id: 1, type: "bus_stop", x: 0, y: 5, rot: 0, level: 1});
    objects.push({id: 2, type: "bus_stop", x: 9, y: 5, rot: 0, level: 1});
    const line = {id: 1, type: "bus", stops: [1, 2], timetable: null, price: null};
    const bus = {line_id: 1, design: catalogDesign("catalog:citara"), cars: 1};
    const electric = {line_id: 1, design: catalogDesign("catalog:ecitara"), cars: 1};

    it("pays ticket income for lines and costs for vehicles", () => {
        const empty = lineRates(line, [], objects);
        expect(empty.income).toBe(0);
        const one = lineRates(line, [bus], objects);
        expect(one.income).toBeGreaterThan(0);
        expect(one.upkeep).toBeGreaterThan(0);

        // a higher price brings fewer riders, but more money per rider
        const expensive = lineRates({...line, price: 9}, [bus], objects);
        expect(expensive.riders).toBeLessThan(one.riders);

        // a timetable with fewer departures than the demand needs carries fewer riders
        const rare = lineRates({...line, timetable: [{from: 0, interval: 120}]}, [bus], objects);
        expect(rare.riders).toBeLessThan(one.riders);

        // the exhaust of the bus lowers the income of the buildings a little
        const rates = cityRates(objects, [bus], [line]);
        expect(rates.pollution).toBeGreaterThan(0);
        expect(rates.lines[line.id].income).toBeCloseTo(lineRates(line, [bus], objects, rates).income);
        expect(rates.income).toBeLessThan(cityRates(objects).income + one.income);
        expect(rates.income).toBeGreaterThan(cityRates(objects).income);
    });

    it("makes quiet and clean vehicles more popular and cheaper to run", () => {
        const diesel = lineRates(line, [bus], objects);
        const clean = lineRates(line, [electric], objects);
        expect(clean.satisfaction).toBeGreaterThan(diesel.satisfaction);
        expect(clean.riders).toBeGreaterThan(diesel.riders);
        // diesel gets more expensive over the years, power cheaper
        expect(lineRates(line, [bus], objects, {year: 2050}).upkeep).toBeGreaterThan(diesel.upkeep);
        expect(lineRates(line, [electric], objects, {year: 2050}).upkeep).toBeLessThan(clean.upkeep);
        expect(cityRates(objects, [electric], [line]).pollution).toBeLessThan(
            cityRates(objects, [bus], [line]).pollution,
        );
    });

    it("lets fewer people ride in a crowded or expensive line", () => {
        const normal = lineRates(line, [bus], objects);
        expect(lineRates({...line, price: 6}, [bus], objects).satisfaction).toBeLessThan(normal.satisfaction);
        expect(lineRates({...line, price: 1}, [bus], objects).satisfaction).toBeGreaterThan(normal.satisfaction);
        expect(lineRates(line, [bus], objects, {pollution: 1}).satisfaction).toBeLessThan(normal.satisfaction);
    });

    it("changes the rates with the effects of events", () => {
        const normal = lineRates(line, [bus], objects, {year: START_YEAR});
        const festival = lineRates(line, [bus], objects, {effects: [{key: "demand", value: 1.3}]});
        expect(festival.riders).toBeGreaterThan(normal.riders);
        const crisis = lineRates(line, [bus], objects, {effects: [{key: "energy", value: 2, energy: "diesel"}]});
        expect(crisis.upkeep).toBeGreaterThan(normal.upkeep);
        const other = lineRates(line, [bus], objects, {effects: [{key: "energy", value: 2, energy: "power"}]});
        expect(other.upkeep).toBeCloseTo(normal.upkeep);
        const heat = lineRates(line, [bus], objects, {effects: [{key: "satisfaction", value: -0.2, ac: false}]});
        expect(heat.satisfaction).toBeCloseTo(normal.satisfaction);
        const riot = lineRates(line, [bus], objects, {effects: [{key: "satisfaction", value: -0.2}]});
        expect(riot.satisfaction).toBeCloseTo(normal.satisfaction - 0.2);
        const share = cityRates(objects, [bus], [line], {effects: [{key: "income", value: 0.5}]});
        expect(share.income).toBeCloseTo(cityRates(objects, [bus], [line]).income * 0.5);
    });

    it("accrues money over time", () => {
        expect(accrue(100, 0, 10 * MINUTE, {income: 5, upkeep: 2})).toBe(130);
        expect(accrue(100, 0, 10 * MINUTE, {income: 0, upkeep: 20})).toBe(0);
    });

    it("caps the offline time", () => {
        const hour = 60 * MINUTE;
        const capped = accrue(0, 0, (MAX_OFFLINE_HOURS + 10) * hour, {income: 1, upkeep: 0});
        expect(capped).toBe(MAX_OFFLINE_HOURS * 60);
    });
});
