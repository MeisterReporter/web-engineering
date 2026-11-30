import {
    BUILDINGS,
    CATCHMENT_RADIUS,
    DRIVES,
    ENERGY_KM_PER_CELL,
    FARE_CHECK,
    FREQUENCY_REFERENCE,
    GAME_MINUTES_PER_SECOND,
    HOURLY_DEMAND,
    MAX_OFFLINE_HOURS,
    POLLUTION_INCOME_MALUS,
    POLLUTION_SCALE,
    PRICE_ELASTICITY,
    RIDERSHIP,
    SATISFACTION,
    SATISFACTION_DEMAND,
    SPEED_DEMAND,
    STORED_UPKEEP,
    TOURIST_CATEGORY,
    VEHICLES,
} from "./balancing.js";
import {accessibleBuildings, needsAccess} from "./access.js";
import {hotelRates, isHotel} from "./hotels.js";
import {buildingStats, incomeFactors, stopAuras} from "./buildings.js";
import {effectBonus, effectFactor} from "./effects.js";
import {energyBalance} from "./energy.js";
import {energyPrice} from "./era.js";
import {cycleSeconds} from "./fleet.js";
import {planLine, stationCenter} from "./lines.js";
import {PowerGrid} from "./powergrid.js";
import {intervalAt, timetableOrDefault} from "./timetable.js";
import {companyPolicy, publicOpinion, staffMorale} from "./policy.js";
import {staffing} from "./staff.js";
import {vehicleCapacity, vehicleStats} from "./vehicles.js";

// planes don't need stops nearby, a share of the whole city flies
const PLANE_CITY_SHARE = 0.15;
const RIDER_CATEGORIES = ["city", "destination"];
// only buses and trains drive through the city, the exhaust of planes doesn't count there
const CITY_TYPES = ["bus", "train"];
const MAX_NOISE = 1.5;

const sum = (values) => values.reduce((a, b) => a + b, 0);
const average = (values) => (values.length === 0 ? 0 : sum(values) / values.length);
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * Capacity of the buildings near the stops: residents and tourists (destinations). Buildings nobody can
 * walk to bring no riders.
 */
function catchment(objects, line, stops, access) {
    const result = {residents: 0, tourists: 0};
    for (const object of objects) {
        const category = BUILDINGS[object.type].category;
        if (!RIDER_CATEGORIES.includes(category)) continue;
        if (needsAccess(object.type) && !access.has(object)) continue;
        let value = buildingStats(object.type, object.level).capacity;
        if (line.type === "plane") {
            value *= PLANE_CITY_SHARE;
        } else {
            const c = stationCenter(object);
            if (!stops.some((stop) => Math.hypot(stop.x - c.x, stop.y - c.y) <= CATCHMENT_RADIUS)) continue;
        }
        result[category === TOURIST_CATEGORY ? "tourists" : "residents"] += value;
    }
    return result;
}

/**
 * Route, vehicles and departures per hour of a line: everything that doesn't depend on the other lines.
 *
 * @returns {Object|null} null without vehicles.
 */
function lineService(line, vehicles, objects) {
    if (vehicles.length === 0) return null;
    const stats = vehicles.map((v) => vehicleStats(v.design, v.cars));
    const {route} = planLine(objects, line.type, line.stops);
    if (route == null) return {stats, route: null};
    const timetable = timetableOrDefault(line.timetable);
    const length = sum(route.lengths);
    const cycleMinutes = cycleSeconds(route, Math.min(...stats.map((s) => s.speed))) * GAME_MINUTES_PER_SECOND;
    const departures = HOURLY_DEMAND.map((_, hour) =>
        Math.min(60 / intervalAt(timetable, hour * 60), (vehicles.length * 60) / cycleMinutes),
    );
    return {stats, route, length, departures};
}

/**
 * Exhaust of all buses, trains and buildings like power plants, 0 (clean air) .. 1 (worst air).
 */
function cityPollution(objects, lines, services) {
    let exhaust = 0;
    for (const object of objects) {
        exhaust += (BUILDINGS[object.type].emissions ?? 0) * (1 + 0.5 * ((object.level ?? 1) - 1));
    }
    lines.forEach((line, index) => {
        const service = services[index];
        if (!CITY_TYPES.includes(line.type) || service?.route == null) return;
        exhaust += sum(service.departures) * service.length * average(service.stats.map((s) => s.emissions));
    });
    return Math.min(exhaust / POLLUTION_SCALE, 1);
}

function rateLine(
    line,
    service,
    objects,
    {year, effects, pollution = 0, supply = {}, access = null, crew = null, opinion = 0.5} = {},
) {
    const empty = {income: 0, upkeep: 0, riders: 0, tourists: 0, satisfaction: null};
    if (service == null) return empty;
    const {stats, route, length, departures} = service;
    let upkeep = sum(stats.map((s) => s.upkeep)) * effectFactor(effects, "upkeep", {type: line.type});
    if (route == null) return {...empty, upkeep};

    const type = VEHICLES[line.type];
    const price = line.price ?? type.ticketPrice.default;
    const targets = stats.map((s) => ({type: line.type, drive: s.drive, energy: s.energy, ac: s.ac}));
    const capacity = average(stats.map((s) => s.capacity));
    // fast lines bring more riders, and they pay more for them
    const maxSpeed = average(stats.map((s) => s.speed)) / type.speedScale;
    const fast = clamp((maxSpeed / type.refSpeed) ** SPEED_DEMAND.exponent, SPEED_DEMAND.min, SPEED_DEMAND.max);
    const fairPrice = type.ticketPrice.default * fast;

    // satisfaction without the crowding, it is added below when the demand is known
    const exhaust = (s) => DRIVES[line.type][s.drive].emissions;
    const priceScore = clamp(fairPrice / price - 1, -1, 1);
    const stopObjects = line.stops.map((id) => objects.find((o) => o.id === id));
    // shops and kiosks near the stops
    const auras = stopAuras(objects, stopObjects);
    let satisfaction =
        SATISFACTION.base +
        SATISFACTION.quiet * average(stats.map((s) => 1 - Math.min(s.noise / MAX_NOISE, 1))) +
        SATISFACTION.clean * average(stats.map((s) => 1 / (1 + exhaust(s)))) +
        SATISFACTION.comfort * average(stats.map((s) => (s.ac ? 1 : 0))) +
        SATISFACTION.price * priceScore -
        SATISFACTION.pollution * pollution +
        auras.satisfaction +
        average(targets.map((target) => effectBonus(effects, "satisfaction", target))) +
        // friendly people who are on time, and what the public thinks of the company
        (crew == null ? 0 : SATISFACTION.crew * (crew.friendliness - 0.5 + crew.punctuality - 0.5)) +
        SATISFACTION.opinion * (opinion - 0.5);

    const reachable = access ?? accessibleBuildings(objects);
    // people can't get to a stop without a way to it
    const stops = stopObjects.filter((stop) => reachable.has(stop)).map(stationCenter);
    const people = catchment(objects, line, stops, reachable);
    const priceFactor = (fairPrice / price) ** PRICE_ELASTICITY;
    const demand = fast * auras.demand * average(targets.map((target) => effectFactor(effects, "demand", target)));
    const touristFactor = average(
        stats.map((s, i) => (1 + s.tourists) * effectFactor(effects, "tourists", targets[i])),
    );
    const residents = people.residents * RIDERSHIP * priceFactor * demand;
    const tourists = people.tourists * touristFactor * RIDERSHIP * priceFactor * demand;

    // how many wanted to ride, but found no seat
    let wanted = 0;
    let seats = 0;
    const hourly = departures.map((count, hour) => {
        const frequency = Math.min(Math.sqrt(FREQUENCY_REFERENCE / Math.max(60 / count, 1)), 1);
        const want = (residents + tourists) * HOURLY_DEMAND[hour] * frequency;
        wanted += want;
        seats += Math.min(want, count * capacity);
        return {want, seats: count * capacity};
    });
    const crowding = wanted > 0 ? 1 - seats / wanted : 0;
    satisfaction = clamp(satisfaction - SATISFACTION.crowding * crowding, 0, 1);
    const satisfied = SATISFACTION_DEMAND.min + SATISFACTION_DEMAND.range * satisfaction;

    // without enough power or fuel fewer vehicles can run
    const running = average(stats.map((s) => supply[s.energy] ?? 1));
    let riders = 0;
    for (const hour of hourly) riders += Math.min(hour.want * satisfied, hour.seats * running);
    const energy = average(
        stats.map((s, i) => s.consumption * energyPrice(s.energy, year) * effectFactor(effects, "energy", targets[i])),
    );
    const energyCosts = sum(departures) * length * ENERGY_KM_PER_CELL * energy * running;
    // overhead line, guideway or tube along the route
    upkeep += energyCosts / 24 + Math.max(...stats.map((s) => s.trackUpkeep)) * length;
    const checked = 1 + FARE_CHECK * (crew?.checked ?? 0);
    const income = ((riders * price) / 24) * effectFactor(effects, "income") * checked;
    const touristShare = residents + tourists > 0 ? tourists / (residents + tourists) : 0;
    return {
        income,
        upkeep,
        riders: Math.round(riders),
        tourists: Math.round(riders * touristShare),
        satisfaction,
    };
}

/**
 * Average income and costs of a line per real minute (= one game hour), over one game day.
 * Riders depend on the buildings near the stops, the ticket price, the hour and how satisfied the passengers
 * are; the timetable and the vehicles limit how many of them can go. Energy costs depend on the year.
 *
 * @param {Object} line - With timetable and price.
 * @param {Object[]} vehicles - Vehicles of the line, with design and cars.
 * @param {Object[]} objects - All objects of the city.
 * @param {{year?: number, effects?: Object[], pollution?: number, supply?: Object<string, number>}} [context] -
 *        Year of the city, effects of the running events, the air of the city (0..1) and the share of the
 *        power and fuel needs that is covered (see energyBalance).
 * @returns {{income: number, upkeep: number, riders: number, tourists: number, satisfaction: number|null}}
 *          riders and tourists per game day, satisfaction 0..1 (null without vehicles).
 */
export function lineRates(line, vehicles, objects, context = {}) {
    return rateLine(line, lineService(line, vehicles, objects), objects, context);
}

/**
 * Income and upkeep of a city per minute. Buildings without power produce nothing but still cost upkeep,
 * their neighbours change their income, exhaust of the city lowers it. Vehicles in the depot cost less.
 *
 * @param {Object[]} objects
 * @param {Object[]} vehicles - With design and cars, line_id null for vehicles in the depot.
 * @param {Object[]} lines
 * @param {{year?: number, effects?: Object[]}} [context]
 * @returns {{income: number, upkeep: number, pollution: number, satisfaction: number|null, riders: number,
 *            energy: Object, lines: Object<number, Object>}} lines: the rates of every line by its id,
 *          energy: see energyBalance.
 */
export function cityRates(objects, vehicles = [], lines = [], context = {}) {
    const grid = new PowerGrid(objects);
    // electric vehicles without power and vehicles without a driver stand at the stop, they still cost but
    // carry nobody. Without a list of the staff (tests of other parts) nobody is missing.
    const standing = grid.standing(objects, lines, vehicles);
    const policy = companyPolicy(context.policy);
    const staff =
        context.staff == null
            ? null
            : staffing(context.staff, objects, vehicles, (v) => vehicleCapacity(v.design, v.cars), {
                  policy,
                  lines: lines.length,
              });
    const opinion = publicOpinion(policy, context.effects, staff?.securityShare ?? 1);
    for (const vehicle of staff?.standing ?? []) standing.add(vehicle);
    const service = staff?.service ?? context.service;
    const running = vehicles.filter((v) => !standing.has(v));
    const services = lines.map((line) =>
        lineService(
            line,
            running.filter((v) => v.line_id === line.id),
            objects,
        ),
    );
    const energy = energyBalance(objects, running, grid);
    const access = accessibleBuildings(objects);
    const pollution = cityPollution(objects, lines, services);
    const neighbours = incomeFactors(objects);
    const eventFactor = effectFactor(context.effects, "income");
    let income = 0;
    let upkeep = 0;
    for (const object of objects) {
        const stats = buildingStats(object.type, object.level);
        upkeep += stats.upkeep;
        const reachable = !needsAccess(object.type) || access.has(object);
        if (stats.income > 0 && grid.supplied(object) && reachable) {
            const air = 1 - POLLUTION_INCOME_MALUS * pollution * (BUILDINGS[object.type].sensitive ?? 1);
            const power = stats.powerUse > 0 ? energy.ratio.power : 1;
            // hotels earn with their rooms, the prices and the stars decide how many are taken
            const base = isHotel(object.type) ? hotelRates(object, service?.[object.id]).income : stats.income;
            income += base * neighbours.get(object) * Math.max(air, 0) * power * eventFactor;
        }
    }
    for (const vehicle of vehicles) {
        const vehicleUpkeep = vehicleStats(vehicle.design, vehicle.cars).upkeep;
        if (vehicle.line_id == null) upkeep += vehicleUpkeep * STORED_UPKEEP;
        else if (standing.has(vehicle)) upkeep += vehicleUpkeep;
    }
    const rates = {};
    let riders = 0;
    let satisfied = 0;
    lines.forEach((line, index) => {
        const crew = staff?.crews[line.type];
        const rate = rateLine(line, services[index], objects, {
            ...context,
            pollution,
            supply: energy.ratio,
            access,
            crew,
            opinion,
        });
        rate.standing = vehicles.filter((v) => v.line_id === line.id && standing.has(v)).length;
        rates[line.id] = rate;
        income += rate.income;
        upkeep += rate.upkeep;
        if (rate.satisfaction != null) {
            riders += rate.riders;
            satisfied += rate.riders * rate.satisfaction;
        }
    });
    upkeep += staff?.wages ?? 0;
    return {
        income,
        upkeep,
        pollution,
        staff: staff == null ? null : summarizeStaff(staff),
        public: {opinion, morale: staffMorale(policy, context.effects)},
        satisfaction: riders > 0 ? satisfied / riders : null,
        riders,
        energy,
        lines: rates,
    };
}

/**
 * What the client needs to know of the staff: plain objects instead of sets and maps.
 */
function summarizeStaff(staff) {
    return {
        standing: staff.standing.size,
        crews: staff.crews,
        service: staff.service,
        wages: staff.wages,
        need: staff.needs.vehicles,
        hotels: Object.fromEntries([...staff.needs.hotels].map(([hotel, need]) => [hotel.id, need])),
        have: staff.have,
        securityShare: staff.securityShare,
    };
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
