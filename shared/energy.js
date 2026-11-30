import {BASE_FUEL, BUILDINGS, STORAGE_FACTOR} from "./balancing.js";
import {buildingStats} from "./buildings.js";
import {PowerGrid} from "./powergrid.js";
import {clampCars, driveOf} from "./vehicles.js";

export const FUELS = Object.keys(BASE_FUEL);

/**
 * What a vehicle needs: MW of power or one place at a fuel depot.
 *
 * @returns {{energy: string, amount: number}}
 */
export function vehicleNeed(design, cars = 1) {
    const drive = driveOf(design);
    if (drive.energy !== "power") return {energy: drive.energy, amount: 1};
    const units = design.type === "train" ? clampCars(design, cars) : 1;
    return {energy: "power", amount: drive.power * units};
}

/**
 * Power and fuel of a city. Wind and sun are only partly there all the time, storage makes more of
 * them usable. Plants and storage that aren't connected to a substation give nothing. Vehicles in the
 * depot need nothing.
 *
 * @param {Object[]} objects
 * @param {Object[]} vehicles - With design and cars, line_id null for vehicles in the depot.
 * @param {PowerGrid} [grid]
 * @returns {{power: {production: number, usable: number, renewable: number, storage: number, demand: number,
 *            unconnected: number}, fuel: Object<string, {supply: number, demand: number}>,
 *            ratio: Object<string, number>}}
 *          ratio: share of the need that is covered per energy (power and fuels), 1 without shortage.
 *          unconnected: MW of plants that aren't connected.
 */
export function energyBalance(objects, vehicles, grid = new PowerGrid(objects)) {
    const power = {production: 0, usable: 0, renewable: 0, storage: 0, demand: 0, unconnected: 0};
    const fuel = {};
    for (const key of FUELS) fuel[key] = {supply: BASE_FUEL[key], demand: 0};
    let firm = 0;
    for (const object of objects) {
        const stats = buildingStats(object.type, object.level);
        const reliability = BUILDINGS[object.type].reliability ?? 1;
        for (const [key, count] of Object.entries(stats.fuel)) fuel[key].supply += count;
        if (grid.supplied(object)) power.demand += stats.powerUse;
        if (stats.production + stats.storage === 0) continue;
        if (!grid.connected(object)) {
            power.unconnected += stats.production;
            continue;
        }
        power.production += stats.production;
        power.storage += stats.storage;
        firm += stats.production * reliability;
        power.renewable += stats.production * (1 - reliability);
    }
    // the storage covers the times without wind and sun
    power.usable = firm + Math.min(power.renewable, power.storage * STORAGE_FACTOR);
    for (const vehicle of vehicles) {
        if (vehicle.line_id == null) continue;
        const need = vehicleNeed(vehicle.design, vehicle.cars);
        if (need.energy === "power") power.demand += need.amount;
        else fuel[need.energy].demand += need.amount;
    }
    const cover = (supply, demand) => (demand <= supply || demand === 0 ? 1 : supply / demand);
    const ratio = {power: cover(power.usable, power.demand)};
    for (const key of FUELS) ratio[key] = cover(fuel[key].supply, fuel[key].demand);
    return {power, fuel, ratio};
}

/**
 * Whether there is enough power or fuel for one more vehicle (or more cars).
 *
 * @param {Object[]} objects
 * @param {Object[]} vehicles - The vehicles that already run.
 * @param {{design: Object, cars: number}} vehicle - The new one.
 * @returns {string|null} Error code: "no_power" or "no_fuel".
 */
export function checkEnergy(objects, vehicles, vehicle, grid = new PowerGrid(objects)) {
    const balance = energyBalance(objects, [...vehicles, {...vehicle, line_id: vehicle.line_id ?? 0}], grid);
    const need = vehicleNeed(vehicle.design, vehicle.cars);
    if (need.energy === "power") return balance.power.demand > balance.power.usable ? "no_power" : null;
    const fuel = balance.fuel[need.energy];
    return fuel.demand > fuel.supply ? "no_fuel" : null;
}
