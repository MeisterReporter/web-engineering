import {BUILDINGS, CATCHMENT_RADIUS, HOURLY_DEMAND} from "@shared/balancing.js";
import {buildingCenter, buildingStats} from "@shared/buildings.js";
import {stopMinutes} from "@shared/fleet.js";
import {planLine} from "@shared/lines.js";
import {intervalAt, nextDeparture, timetableOrDefault} from "@shared/timetable.js";
import {vehicleStats} from "@shared/vehicles.js";
import {t} from "../i18n.js";
import {themeColor} from "./theme.js";

const ROUTE_COLORS = 8;
const DAY = 24 * 60;
// a stop is named after a place like this when it is this close
const LANDMARK_RADIUS = 4;
const LANDMARKS = ["airport", "stadium", "museum", "cinema", "hotel", "park_large", "park", "supermarket", "highrise"];

/**
 * CSS variable with the color of a line, the lines get the colors one after another.
 */
export function routeColorVar(city, line) {
    return `--color-route-${city.lines.indexOf(line) % ROUTE_COLORS}`;
}

export function routeColor(city, line) {
    return themeColor(routeColorVar(city, line));
}

export function lineName(city, line) {
    return t("fleet.lineName", {number: city.lines.indexOf(line) + 1, type: t(`vehicles.${line.type}`)});
}

/**
 * Names for all stations: after a place nearby, the first train station is the main station, the others
 * get street names. The same city always gets the same names.
 *
 * @returns {Map<number, string>} name per object id
 */
export function stationNames(objects) {
    const names = new Map();
    const used = new Set();
    const streets = t("names.streets").split("|");
    const stations = objects.filter((o) => BUILDINGS[o.type].station != null).sort((a, b) => a.id - b.id);
    for (const station of stations) {
        const c = buildingCenter(station);
        let name = null;
        if (station.type === "train_station" && !used.has(t("names.mainStation"))) name = t("names.mainStation");
        if (name == null && station.type !== "airport") {
            let best = Infinity;
            for (const other of objects) {
                if (!LANDMARKS.includes(other.type) || other === station) continue;
                const o = buildingCenter(other);
                const distance = Math.hypot(o.x - c.x, o.y - c.y);
                if (distance <= LANDMARK_RADIUS && distance < best) {
                    best = distance;
                    name = t(`names.landmarks.${other.type}`);
                }
            }
        }
        if (station.type === "airport") name = t("names.airport");
        if (name == null || used.has(name)) {
            const street = streets[(station.x * 31 + station.y * 17) % streets.length];
            name = station.type === "train_station" ? t("names.station", {street}) : street;
        }
        let unique = name;
        for (let n = 2; used.has(unique); n++) unique = `${name} ${n}`;
        used.add(unique);
        names.set(station.id, unique);
    }
    return names;
}

/**
 * Route, speed and the minutes from the first stop to every stop of a line. Null if the line can't run.
 */
export function lineSchedule(city, line) {
    const {route} = planLine(city.objects, line.type, line.stops);
    const vehicles = city.vehicles.filter((v) => v.line_id === line.id);
    if (route == null || vehicles.length === 0) return null;
    const speed = Math.min(...vehicles.map((v) => vehicleStats(v.design, v.cars).speed));
    return {route, speed, minutes: stopMinutes(route, speed), timetable: timetableOrDefault(line.timetable)};
}

/**
 * Next departures of all lines at a stop, sorted by time.
 *
 * @param {Object} city
 * @param {number} stopId
 * @param {number} minute - Game minute of the day.
 * @param {number} count
 * @returns {{line: Object, minute: number, next: number}[]} next: id of the following stop
 */
export function departuresAt(city, stopId, minute, count) {
    const result = [];
    for (const line of city.lines) {
        const index = line.stops.indexOf(stopId);
        if (index < 0) continue;
        const schedule = lineSchedule(city, line);
        if (schedule == null) continue;
        const offset = schedule.minutes[index];
        let start = nextDeparture(schedule.timetable, minute - offset);
        for (let i = 0; i < count; i++) {
            result.push({line, minute: (start + offset) % DAY, next: line.stops[(index + 1) % line.stops.length]});
            start = nextDeparture(schedule.timetable, start + 1);
        }
    }
    const ahead = (m) => (m - minute + DAY) % DAY;
    return result.sort((a, b) => ahead(a.minute) - ahead(b.minute)).slice(0, count);
}

/**
 * Rough number of people waiting at a stop right now: riders of the hour spread over the stops,
 * waiting half the interval on average.
 */
export function waitingAt(city, stopId, minute) {
    const hour = Math.floor(minute / 60) % 24;
    const share = HOURLY_DEMAND[hour] / HOURLY_DEMAND.reduce((a, b) => a + b, 0);
    let waiting = 0;
    for (const line of city.lines) {
        if (!line.stops.includes(stopId)) continue;
        const riders = city.rates.lines?.[line.id]?.riders ?? 0;
        const interval = intervalAt(timetableOrDefault(line.timetable), minute);
        waiting += ((riders * share) / line.stops.length) * (interval / 2 / 60);
    }
    return Math.round(waiting);
}

/**
 * Buildings around a stop whose people use it.
 *
 * @returns {{buildings: number, residents: number, visitors: number}}
 */
export function catchmentOf(city, stop) {
    const c = buildingCenter(stop);
    const result = {buildings: 0, residents: 0, visitors: 0};
    for (const object of city.objects) {
        const category = BUILDINGS[object.type].category;
        if (category !== "city" && category !== "destination") continue;
        const o = buildingCenter(object);
        if (Math.hypot(o.x - c.x, o.y - c.y) > CATCHMENT_RADIUS) continue;
        result.buildings++;
        const capacity = buildingStats(object.type, object.level).capacity;
        if (category === "city") result.residents += capacity;
        else result.visitors += capacity;
    }
    return result;
}

export function formatTime(minute) {
    const m = ((Math.round(minute) % DAY) + DAY) % DAY;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
