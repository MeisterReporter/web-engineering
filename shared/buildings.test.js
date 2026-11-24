import {describe, expect, it} from "vitest";
import {BUILD_CATEGORIES, BUILDINGS, LEVEL_STEP} from "./balancing.js";
import {buildingStats, cityStats, unlockConditions, unmetConditions, upgradeCost} from "./buildings.js";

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

    it("knows the conditions of levels", () => {
        expect(unlockConditions("road")).toEqual([]);
        expect(unlockConditions("airport", 2)[0].id).toBe("train_station");
        expect(unlockConditions("airport", 3)).toEqual([]);
    });
});
