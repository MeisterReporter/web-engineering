import {BRIDGE_COST_FACTOR, BUILDINGS, LEVEL_BONUS, LEVEL_STEP, UPGRADE_COST_FACTOR} from "./balancing.js";

/**
 * Values of a building at a given level.
 *
 * @param {string} type
 * @param {number} level
 * @returns {{capacity: number, fun: number, health: number, upkeep: number, income: number, vehicles: number}}
 */
export function buildingStats(type, level = 1) {
    const building = BUILDINGS[type];
    const bonus = (key) => 1 + LEVEL_BONUS[key] * (level - 1);
    return {
        capacity: Math.round((building.capacity ?? 0) * bonus("capacity")),
        fun: Math.min((building.fun ?? 0) * bonus("fun"), 1),
        health: Math.round((building.health ?? 0) * bonus("health")),
        upkeep: building.upkeep * bonus("upkeep"),
        income: (building.income ?? 0) * bonus("income"),
        vehicles: Math.floor((building.vehicles ?? 0) * bonus("vehicles")),
    };
}

/** Price for upgrading from `level` to `level + 1`. */
export function upgradeCost(type, level) {
    return Math.round(BUILDINGS[type].cost * UPGRADE_COST_FACTOR * level);
}

/**
 * @typedef {Object} CityStats
 * @property {number} value - Money spent on objects and vehicles.
 * @property {number} level - Player level, derived from the value.
 * @property {Object<string, number[]>} levels - Levels of all buildings per type.
 * @property {Object<string, number>} capacity - Sum of the capacities per category.
 */

/**
 * Collects the values needed to check unlock conditions.
 *
 * @param {import("./grid.js").GridObject[]} objects - Objects with `spent`.
 * @param {{cost: number}[]} [vehicles]
 * @returns {CityStats}
 */
export function cityStats(objects, vehicles = []) {
    const stats = {value: 0, level: 1, levels: {}, capacity: {}};
    for (const object of objects) {
        stats.value += object.spent ?? BUILDINGS[object.type].cost;
        (stats.levels[object.type] ??= []).push(object.level ?? 1);
        const category = BUILDINGS[object.type].category;
        stats.capacity[category] = (stats.capacity[category] ?? 0) + buildingStats(object.type, object.level).capacity;
    }
    for (const vehicle of vehicles) {
        stats.value += vehicle.cost;
    }
    stats.value = Math.round(stats.value);
    stats.level = 1 + Math.floor(stats.value / LEVEL_STEP);
    return stats;
}

function conditionMet(condition, stats, money) {
    switch (condition.type) {
        case "level":
            return stats.level >= condition.min;
        case "value":
            return stats.value >= condition.min;
        case "money":
            return money >= condition.min;
        case "capacity":
            return (stats.capacity[condition.category] ?? 0) >= condition.min;
        case "building": {
            const levels = stats.levels[condition.id] ?? [];
            const matching = levels.filter((level) => level >= (condition.minLevel ?? 1));
            return matching.length >= (condition.count ?? 1);
        }
        default:
            console.warn("conditionMet: unknown condition " + condition.type);
            return false;
    }
}

/**
 * Returns the conditions that are not met yet. Empty means unlocked.
 *
 * @param {Object[]} conditions - See the comment above BUILDINGS in balancing.js.
 * @param {CityStats} stats
 * @param {number} money
 * @returns {Object[]}
 */
export function unmetConditions(conditions, stats, money) {
    return (conditions ?? []).filter((condition) => !conditionMet(condition, stats, money));
}

/**
 * Conditions to build a type, or to upgrade it to `level` if given.
 */
export function unlockConditions(type, level = 1) {
    if (level === 1) return BUILDINGS[type].unlock ?? [];
    return BUILDINGS[type].levelUnlock?.[level] ?? [];
}

/**
 * Price of a new object, bridge cells are more expensive.
 *
 * @param {string} type
 * @param {number} bridges - Number of cells over water.
 */
export function buildCost(type, bridges = 0) {
    const cost = BUILDINGS[type].cost;
    return cost + bridges * cost * (BRIDGE_COST_FACTOR - 1);
}
