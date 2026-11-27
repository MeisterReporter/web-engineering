import {MAX_OFFLINE_HOURS, VEHICLES} from "./balancing.js";
import {buildingStats} from "./buildings.js";
import {isSupplied} from "./supply.js";

/**
 * Income and upkeep of a city per minute. Buildings without power produce nothing but still cost upkeep.
 *
 * @param {Object[]} objects
 * @param {{type: string}[]} vehicles
 * @returns {{income: number, upkeep: number}}
 */
export function cityRates(objects, vehicles = []) {
    let income = 0;
    let upkeep = 0;
    for (const object of objects) {
        const stats = buildingStats(object.type, object.level);
        upkeep += stats.upkeep;
        if (stats.income > 0 && isSupplied(objects, object)) {
            income += stats.income;
        }
    }
    for (const vehicle of vehicles) {
        income += VEHICLES[vehicle.type].income;
        upkeep += VEHICLES[vehicle.type].upkeep;
    }
    return {income, upkeep};
}

/**
 * Money after the time between `since` and `now`. Offline time is capped and the money never goes below 0.
 *
 * @param {number} money
 * @param {number} since - Timestamp in ms.
 * @param {number} now - Timestamp in ms.
 * @param {{income: number, upkeep: number}} rates - Per minute.
 * @returns {number}
 */
export function accrue(money, since, now, rates) {
    const minutes = Math.min(Math.max(now - since, 0), MAX_OFFLINE_HOURS * 3600 * 1000) / 60000;
    return Math.max(money + (rates.income - rates.upkeep) * minutes, 0);
}
