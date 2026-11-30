import fs from "fs";
import {describe, expect, it} from "vitest";
import {BUILD_CATEGORIES, BUILDINGS, LEVEL_STEP} from "./balancing.js";
import {
    buildingStats,
    cityStats,
    incomeFactors,
    stopAuras,
    unlockConditions,
    unmetConditions,
    upgradeCost,
} from "./buildings.js";

describe("balancing", () => {
    it("has at least two buildings per category", () => {
        for (const category of BUILD_CATEGORIES) {
            const count = Object.values(BUILDINGS).filter((b) => b.category === category).length;
            expect(count).toBeGreaterThanOrEqual(2);
        }
    });

    it("only references existing buildings in conditions", () => {
        for (const building of Object.values(BUILDINGS)) {
            const conditions = [...(building.unlock ?? []), ...Object.values(building.levelUnlock ?? {}).flat()];
            for (const condition of conditions.filter((c) => c.type === "building")) {
                expect(BUILDINGS[condition.id]).toBeDefined();
            }
        }
    });
});

describe("levels", () => {
    it("increases capacity, fun, health and upkeep", () => {
        const one = buildingStats("hotel", 1);
        const three = buildingStats("hotel", 3);
        expect(three.capacity).toBeGreaterThan(one.capacity);
        expect(three.fun).toBeGreaterThan(one.fun);
        expect(three.health).toBeGreaterThan(one.health);
        expect(three.upkeep).toBeGreaterThan(one.upkeep);
        expect(upgradeCost("hotel", 2)).toBeGreaterThan(upgradeCost("hotel", 1));
    });
});

describe("unlocks", () => {
    const objects = [
        {type: "bus_stop", level: 1, spent: 300},
        {type: "bus_stop", level: 2, spent: 540},
        {type: "train_station", level: 2, spent: 5400},
    ];

    it("derives value and level from the spent money", () => {
        const stats = cityStats([{type: "road", spent: LEVEL_STEP}], [{cost: LEVEL_STEP}]);
        expect(stats.value).toBe(2 * LEVEL_STEP);
        expect(stats.level).toBe(3);
    });

    it("checks building, level and count conditions", () => {
        const stats = cityStats(objects);
        expect(unmetConditions([{type: "building", id: "bus_stop", count: 2}], stats, 0)).toHaveLength(0);
        expect(unmetConditions([{type: "building", id: "bus_stop", minLevel: 2, count: 2}], stats, 0)).toHaveLength(1);
        expect(unmetConditions([{type: "building", id: "train_station", minLevel: 2}], stats, 0)).toHaveLength(0);
        expect(unmetConditions([{type: "building", id: "airport"}], stats, 0)).toHaveLength(1);
    });

    it("checks money, value and capacity", () => {
        const stats = cityStats(objects);
        const conditions = [
            {type: "money", min: 1000},
            {type: "value", min: 1000},
            {type: "capacity", category: "transport", min: 200},
        ];
        expect(unmetConditions(conditions, stats, 500).map((c) => c.type)).toEqual(["money"]);
        expect(unmetConditions(conditions, stats, 5000)).toHaveLength(0);
    });

    it("allows some buildings only once", () => {
        const none = cityStats([]);
        const one = cityStats([{type: "headquarters", level: 1}]);
        expect(unmetConditions(unlockConditions("headquarters"), none, 1e6)).toEqual([]);
        expect(unmetConditions(unlockConditions("headquarters"), one, 1e6)).toHaveLength(1);
        expect(unmetConditions(unlockConditions("town_hall"), one, 1e6)).toEqual([]);
    });

    it("knows the conditions of levels", () => {
        expect(unlockConditions("road")).toEqual([]);
        expect(unlockConditions("airport", 2)[0].id).toBe("train_station");
        expect(unlockConditions("airport", 3)).toEqual([]);
    });
});

describe("neighbours", () => {
    const make = (type, x, y) => ({type, x, y, rot: 0, level: 1});

    it("changes the income of homes near shops and power plants", () => {
        const home = make("residential", 10, 10);
        const villa = make("villa", 14, 10);
        const market = make("supermarket", 12, 13);
        expect(incomeFactors([home, market]).get(home)).toBeCloseTo(1.1);
        const plant = make("power_plant", 12, 8);
        const factors = incomeFactors([home, villa, plant]);
        expect(factors.get(home)).toBeCloseTo(0.85);
        // the villa suffers twice
        expect(factors.get(villa)).toBeCloseTo(0.7);
        expect(factors.get(plant)).toBe(1);
    });

    it("makes waiting nicer at stops near a kiosk", () => {
        const stop = make("bus_stop", 5, 5);
        expect(stopAuras([stop, make("kiosk", 6, 5)], [stop]).satisfaction).toBeCloseTo(0.05);
        expect(stopAuras([stop, make("kiosk", 20, 5)], [stop]).satisfaction).toBe(0);
        expect(stopAuras([stop, make("cinema", 7, 5)], [stop]).demand).toBeCloseTo(1.08);
    });

    it("unlocks buildings by year", () => {
        const conditions = unlockConditions("solar_park");
        expect(unmetConditions(conditions, cityStats([], [], 2005), 0)).toHaveLength(1);
        expect(unmetConditions(conditions, cityStats([], [], 2010), 0)).toHaveLength(0);
    });
});

describe("assets", () => {
    const exists = (path) => fs.existsSync(new URL(`../frontend/public/${path}`, import.meta.url));

    it("has a model for every level and look and an icon for every building", () => {
        for (const [type, building] of Object.entries(BUILDINGS)) {
            expect(exists(`img/icons/${type}.png`), type).toBe(true);
            if (building.curve != null) expect(exists(`models/${type}.glb`), type).toBe(true);
            if (building.track != null) continue;
            for (let level = 1; level <= building.maxLevel; level++) {
                for (let variant = 1; variant <= (building.variants ?? 1); variant++) {
                    const base = variant > 1 ? `${type}_v${variant}` : type;
                    const name = level > 1 ? `${base}_${level}` : base;
                    expect(exists(`models/${name}.glb`), name).toBe(true);
                }
            }
        }
    });
});
