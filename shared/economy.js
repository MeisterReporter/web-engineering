import {
    BUILDINGS,
    CATCHMENT_RADIUS,
    CELL_KM,
    FREQUENCY_REFERENCE,
    GAME_MINUTES_PER_SECOND,
    HOURLY_DEMAND,
    MAX_OFFLINE_HOURS,
    PRICE_ELASTICITY,
    RIDERSHIP,
    VEHICLES,
} from "./balancing.js";
import {buildingStats} from "./buildings.js";
import {cycleSeconds} from "./fleet.js";
import {planLine, stationCenter} from "./lines.js";
import {isSupplied} from "./supply.js";
import {intervalAt, timetableOrDefault} from "./timetable.js";
import {vehicleStats} from "./vehicles.js";

// planes don't need stops nearby, a share of the whole city flies
const PLANE_CITY_SHARE = 0.15;
const RIDER_CATEGORIES = ["city", "destination"];

function catchment(objects, line, stops) {
    let capacity = 0;
    for (const object of objects) {
        if (!RIDER_CATEGORIES.includes(BUILDINGS[object.type].category)) continue;
        const value = buildingStats(object.type, object.level).capacity;
        if (line.type === "plane") {
            capacity += value * PLANE_CITY_SHARE;
            continue;
        }
        const c = stationCenter(object);
        if (stops.some((stop) => Math.hypot(stop.x - c.x, stop.y - c.y) <= CATCHMENT_RADIUS)) {
            capacity += value;
        }
    }
    return capacity;
}

/**
 * Average income and costs of a line per real minute (= one game hour), over one game day.
 * Riders depend on the buildings near the stops, the ticket price and the hour; the timetable and
 * the vehicles limit how many of them can go.
 *
 * @param {Object} line - With timetable and price.
 * @param {Object[]} vehicles - Vehicles of the line, with design and cars.
 * @param {Object[]} objects - All objects of the city.
 * @returns {{income: number, upkeep: number, riders: number}} riders per game day
 */
export function lineRates(line, vehicles, objects) {
    if (vehicles.length === 0) return {income: 0, upkeep: 0, riders: 0};
    const {route} = planLine(objects, line.type, line.stops);
    const stats = vehicles.map((v) => vehicleStats(v.design, v.cars));
    let upkeep = stats.reduce((sum, s) => sum + s.upkeep, 0);
    if (route == null) return {income: 0, upkeep, riders: 0};

    const type = VEHICLES[line.type];
    const price = line.price ?? type.ticketPrice.default;
    const timetable = timetableOrDefault(line.timetable);
    const length = route.lengths.reduce((a, b) => a + b, 0);
    const capacity = stats.reduce((sum, s) => sum + s.capacity, 0) / stats.length;
    const consumption = stats.reduce((sum, s) => sum + s.consumption, 0) / stats.length;
    const cycleMinutes = cycleSeconds(route, Math.min(...stats.map((s) => s.speed))) * GAME_MINUTES_PER_SECOND;
    const stops = line.stops.map((id) => stationCenter(objects.find((o) => o.id === id)));
    const demandBase =
        catchment(objects, line, stops) * RIDERSHIP * (type.ticketPrice.default / price) ** PRICE_ELASTICITY;

    let income = 0;
    let running = 0;
    let riders = 0;
    for (let hour = 0; hour < 24; hour++) {
        const interval = intervalAt(timetable, hour * 60);
        const departures = Math.min(60 / interval, (vehicles.length * 60) / cycleMinutes);
        const frequency = Math.min(Math.sqrt(FREQUENCY_REFERENCE / Math.max(60 / departures, 1)), 1);
        const hourRiders = Math.min(demandBase * HOURLY_DEMAND[hour] * frequency, departures * capacity);
        riders += hourRiders;
        income += hourRiders * price;
        running += departures * length * CELL_KM * consumption * type.energyPrice;
    }
    upkeep += running / 24;
    return {income: income / 24, upkeep, riders: Math.round(riders)};
}

/**
 * Income and upkeep of a city per minute. Buildings without power produce nothing but still cost upkeep.
 *
 * @param {Object[]} objects
 * @param {Object[]} vehicles - With design and cars.
 * @param {Object[]} lines
 * @returns {{income: number, upkeep: number}}
 */
export function cityRates(objects, vehicles = [], lines = []) {
    let income = 0;
    let upkeep = 0;
    for (const object of objects) {
        const stats = buildingStats(object.type, object.level);
        upkeep += stats.upkeep;
        if (stats.income > 0 && isSupplied(objects, object)) {
            income += stats.income;
        }
    }
    for (const line of lines) {
        const rates = lineRates(
            line,
            vehicles.filter((v) => v.line_id === line.id),
            objects,
        );
        income += rates.income;
        upkeep += rates.upkeep;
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
