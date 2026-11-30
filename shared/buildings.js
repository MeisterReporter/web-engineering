import {
    BRIDGE_COST_FACTOR,
    BUILDINGS,
    HOMES,
    LEVEL_BONUS,
    LEVEL_STEP,
    MOVE_FEE,
    UPGRADE_COST_FACTOR,
} from "./balancing.js";
import {objectSize} from "./grid.js";

/**
 * Values of a building at a given level.
 *
 * @param {string} type
 * @param {number} level
 * @returns {{capacity: number, fun: number, health: number, upkeep: number, income: number, vehicles: number,
 *            powerUse: number, production: number, storage: number, fuel: Object<string, number>}}
 *          powerUse and production in MW, storage in MWh, fuel: vehicles per energy.
 */
export function buildingStats(type, level = 1) {
    const building = BUILDINGS[type];
    const bonus = (key) => 1 + LEVEL_BONUS[key] * (level - 1);
    const fuel = {};
    for (const [energy, count] of Object.entries(building.fuel ?? {})) fuel[energy] = Math.floor(count * bonus("fuel"));
    return {
        capacity: Math.round((building.capacity ?? 0) * bonus("capacity")),
        fun: Math.min((building.fun ?? 0) * bonus("fun"), 1),
        health: Math.round((building.health ?? 0) * bonus("health")),
        upkeep: building.upkeep * bonus("upkeep"),
        income: (building.income ?? 0) * bonus("income"),
        vehicles: Math.floor((building.vehicles ?? 0) * bonus("vehicles")),
        powerUse: (building.powerUse ?? 0) * bonus("powerUse"),
        production: (building.production ?? 0) * bonus("production"),
        storage: (building.storage ?? 0) * bonus("storage"),
        supply: (building.supply ?? 0) * bonus("supply"),
        railSupply: (building.railSupply ?? 0) * bonus("railSupply"),
        fuel,
    };
}

/**
 * Whether a building can be moved: roads, rails and wires are built again instead.
 */
export function isMovable(type) {
    return BUILDINGS[type].track == null && BUILDINGS[type].wire == null && !BUILDINGS[type].fixed;
}

export function moveFee(object) {
    return Math.round(object.spent * MOVE_FEE);
}

export function buildingCenter(object) {
    const [w, h] = objectSize(object.type, object.rot ?? 0);
    return {x: object.x + w / 2, y: object.y + h / 2};
}

function inRange(source, target, radius) {
    const a = buildingCenter(source);
    const b = buildingCenter(target);
    return Math.hypot(a.x - b.x, a.y - b.y) <= radius;
}

function isTarget(aura, type) {
    if (aura.targets === "homes") return HOMES.includes(type);
    return Array.isArray(aura.targets) && aura.targets.includes(type);
}

/**
 * Factor on the income of every building from the auras of its neighbours. Sensitive buildings suffer
 * more from bad neighbours.
 *
 * @param {Object[]} objects
 * @returns {Map<Object, number>} factor per object
 */
export function incomeFactors(objects) {
    const sources = objects.filter((o) => BUILDINGS[o.type].aura?.some((a) => a.key === "income"));
    const factors = new Map();
    for (const object of objects) {
        const sensitive = BUILDINGS[object.type].sensitive ?? 1;
        let factor = 1;
        for (const source of sources) {
            if (source === object) continue;
            for (const aura of BUILDINGS[source.type].aura) {
                if (aura.key !== "income" || !isTarget(aura, object.type) || !inRange(source, object, aura.radius)) {
                    continue;
                }
                factor *= aura.value < 1 ? 1 - (1 - aura.value) * sensitive : aura.value;
            }
        }
        factors.set(object, Math.max(factor, 0));
    }
    return factors;
}

/**
 * Auras of the buildings near the stops of a line: added satisfaction and factor on the demand.
 * Every building counts once per line, even when it is near several stops.
 *
 * @param {Object[]} objects
 * @param {Object[]} stops - The stop objects of the line.
 * @returns {{satisfaction: number, demand: number}}
 */
export function stopAuras(objects, stops) {
    const result = {satisfaction: 0, demand: 1};
    for (const source of objects) {
        for (const aura of BUILDINGS[source.type].aura ?? []) {
            if (aura.targets !== "stops" || !stops.some((stop) => inRange(source, stop, aura.radius))) continue;
            if (aura.key === "satisfaction") result.satisfaction += aura.value;
            if (aura.key === "demand") result.demand *= aura.value;
        }
    }
    return result;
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
 * @property {number} year
 */

/**
 * Collects the values needed to check unlock conditions.
 *
 * @param {import("./grid.js").GridObject[]} objects - Objects with `spent`.
 * @param {{cost: number}[]} [vehicles]
 * @param {number} [year] - Year of the city, for unlocks by year.
 * @returns {CityStats}
 */
export function cityStats(objects, vehicles = [], year = 0) {
    const stats = {value: 0, level: 1, levels: {}, capacity: {}, year};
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
        case "year":
            return stats.year >= condition.min;
        case "capacity":
            return (stats.capacity[condition.category] ?? 0) >= condition.min;
        case "single":
            return (stats.levels[condition.id] ?? []).length === 0;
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
    if (level === 1) {
        const unlock = BUILDINGS[type].unlock ?? [];
        // some buildings a city has only once
        return BUILDINGS[type].single ? [...unlock, {type: "single", id: type}] : unlock;
    }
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
