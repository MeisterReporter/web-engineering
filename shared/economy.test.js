import {describe, expect, it} from "vitest";
import {MAX_OFFLINE_HOURS} from "./balancing.js";
import {accrue, cityRates, lineRates} from "./economy.js";
import {catalogDesign} from "./vehicles.js";

const MINUTE = 60000;

describe("economy", () => {
    const plant = {type: "power_plant", x: 0, y: 0, rot: 0, level: 1};
    const house = {type: "residential", x: 3, y: 0, rot: 0, level: 1};
    const farHouse = {type: "residential", x: 60, y: 60, rot: 0, level: 1};

    it("only pays income for supplied buildings", () => {
        const supplied = cityRates([plant, house]);
        const unsupplied = cityRates([plant, farHouse]);
        expect(supplied.income).toBeGreaterThan(0);
        expect(unsupplied.income).toBe(0);
        expect(unsupplied.upkeep).toBe(supplied.upkeep);
    });

    it("pays ticket income for lines and costs for vehicles", () => {
        const objects = [plant, house];
        for (let x = 1; x <= 8; x++) {
            objects.push({id: 100 + x, type: "road", x, y: 5, rot: 0, level: 1});
            objects.push({id: 200 + x, type: "commercial", x, y: 4, rot: 0, level: 1});
        }
        objects.push({id: 1, type: "bus_stop", x: 0, y: 5, rot: 0, level: 1});
        objects.push({id: 2, type: "bus_stop", x: 9, y: 5, rot: 0, level: 1});
        const line = {id: 1, type: "bus", stops: [1, 2], timetable: null, price: null};
        const bus = {line_id: 1, design: catalogDesign("catalog:citara"), cars: 1};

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

        const rates = cityRates(objects, [bus], [line]);
        expect(rates.income).toBeCloseTo(cityRates(objects).income + one.income);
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
