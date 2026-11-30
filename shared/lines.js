import {BUILDINGS, GRID_SIZE, MAX_LINE_STOPS, VEHICLES} from "./balancing.js";
import {buildingStats} from "./buildings.js";
import {footprint, objectSize, Occupancy} from "./grid.js";
import {curveGeometry, isCurve, roundCorners} from "./tracks.js";

const NEIGHBOURS = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
];

/**
 * Track type a vehicle type drives on, planes fly directly.
 */
export function vehicleTrack(type) {
    return {bus: "road", train: "rail", plane: null}[type];
}

function carries(object, track) {
    if (object == null) return false;
    const building = BUILDINGS[object.type];
    return building.track === track || building.connects === track;
}

export function stationCenter(object) {
    const [w, h] = objectSize(object.type, object.rot);
    return {x: object.x + w / 2, y: object.y + h / 2};
}

/**
 * Shortest way between two stations over roads or rails (breadth first search). Curve pieces are only
 * entered at one end and left at the other. Returns the points of the way, starting in the first and ending
 * in the second station, with rounded corners and the arcs of the curves, or null if they are not connected.
 *
 * @param {Occupancy} occupancy
 * @param {Object} from - Station object.
 * @param {Object} to - Station object.
 * @param {string} track - "road" or "rail".
 * @returns {{x: number, y: number}[]|null}
 */
export function trackPath(occupancy, from, to, track) {
    const previous = new Int32Array(GRID_SIZE * GRID_SIZE).fill(-2);
    // the arc that leads to a cell behind a curve
    const arcs = new Map();
    const queue = [];
    for (const cell of footprint(from.type, from.x, from.y, from.rot)) {
        const index = cell.y * GRID_SIZE + cell.x;
        previous[index] = -1;
        queue.push(index);
    }
    for (let head = 0; head < queue.length; head++) {
        const index = queue[head];
        const x = index % GRID_SIZE;
        const y = Math.floor(index / GRID_SIZE);
        if (occupancy.get(x, y) === to) {
            const points = [];
            for (let i = index; i !== -1; i = previous[i]) {
                points.push({x: (i % GRID_SIZE) + 0.5, y: Math.floor(i / GRID_SIZE) + 0.5});
                if (arcs.has(i)) points.push(...[...arcs.get(i)].reverse());
            }
            points.reverse();
            return roundCorners([stationCenter(from), ...points, stationCenter(to)]);
        }
        for (const [dx, dy] of NEIGHBOURS) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
            const object = occupancy.get(nx, ny);
            if (isCurve(object)) {
                // through the curve to the cell behind its other end
                if (BUILDINGS[object.type].track !== track) continue;
                const {points, ends} = curveGeometry(object);
                const side = ends.findIndex((end) => end.x === x && end.y === y);
                const exit = ends[1 - side];
                if (side < 0 || exit.x < 0 || exit.y < 0 || exit.x >= GRID_SIZE || exit.y >= GRID_SIZE) continue;
                const behind = exit.y * GRID_SIZE + exit.x;
                const other = occupancy.get(exit.x, exit.y);
                if (previous[behind] !== -2 || isCurve(other) || !carries(other, track)) continue;
                previous[behind] = index;
                arcs.set(behind, side === 0 ? points : [...points].reverse());
                queue.push(behind);
                continue;
            }
            const next = ny * GRID_SIZE + nx;
            if (previous[next] !== -2 || !carries(object, track)) continue;
            // other stations are fine to pass, the line just doesn't stop there
            previous[next] = index;
            queue.push(next);
        }
    }
    return null;
}

/**
 * @typedef {Object} LineRoute
 * @property {{x: number, y: number}[][]} segments - Way from stop i to stop i + 1 (the last one back to the first).
 * @property {number[]} lengths - Length of every segment in cells.
 */

/**
 * Checks a line and computes the way the vehicles drive. Lines are loops: after the last stop the
 * vehicles drive back to the first one.
 *
 * @param {Object[]} objects - All objects of the city.
 * @param {string} type - Vehicle type.
 * @param {number[]} stopIds
 * @returns {{error: string|null, route: LineRoute|null}}
 */
export function planLine(objects, type, stopIds) {
    const vehicle = VEHICLES[type];
    if (vehicle == null || !Array.isArray(stopIds)) return {error: "invalid_request", route: null};
    if (stopIds.length < 2) return {error: "too_few_stops", route: null};
    if (stopIds.length > MAX_LINE_STOPS) return {error: "too_many_stops", route: null};
    if (new Set(stopIds).size !== stopIds.length) return {error: "duplicate_stop", route: null};

    const stops = stopIds.map((id) => objects.find((o) => o.id === id));
    if (stops.some((stop) => stop == null || BUILDINGS[stop.type].station !== vehicle.station)) {
        return {error: "wrong_station", route: null};
    }

    const occupancy = new Occupancy(objects);
    const track = vehicleTrack(type);
    const segments = [];
    for (let i = 0; i < stops.length; i++) {
        const from = stops[i];
        const to = stops[(i + 1) % stops.length];
        const path = track == null ? [stationCenter(from), stationCenter(to)] : trackPath(occupancy, from, to, track);
        if (path == null) return {error: "not_connected", route: null};
        segments.push(path);
    }
    const lengths = segments.map((path) => {
        let length = 0;
        for (let i = 1; i < path.length; i++) {
            length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
        }
        return length;
    });
    return {error: null, route: {segments, lengths}};
}

/**
 * How many more vehicles of a type the depots can take.
 *
 * @param {Object[]} objects
 * @param {{type: string}[]} vehicles - Existing vehicles.
 * @param {string} type
 */
export function freeDepotSlots(objects, vehicles, type) {
    const depot = VEHICLES[type].depot;
    const slots = objects
        .filter((o) => o.type === depot)
        .reduce((sum, o) => sum + buildingStats(o.type, o.level).vehicles, 0);
    return slots - vehicles.filter((v) => v.type === type).length;
}

/**
 * Position on a line route after driving `distance` cells from the first stop. Wraps around.
 *
 * @param {LineRoute} route
 * @param {number} distance
 * @returns {{x: number, y: number, angle: number, segment: number}} angle is the driving direction in radians.
 */
export function routePoint(route, distance) {
    const total = route.lengths.reduce((a, b) => a + b, 0);
    let rest = ((distance % total) + total) % total;
    for (let s = 0; s < route.segments.length; s++) {
        if (rest > route.lengths[s] && s < route.segments.length - 1) {
            rest -= route.lengths[s];
            continue;
        }
        const path = route.segments[s];
        for (let i = 1; i < path.length; i++) {
            const a = path[i - 1];
            const b = path[i];
            const length = Math.hypot(b.x - a.x, b.y - a.y);
            if (rest <= length || i === path.length - 1) {
                const t = length > 0 ? Math.min(rest / length, 1) : 0;
                return {
                    x: a.x + (b.x - a.x) * t,
                    y: a.y + (b.y - a.y) * t,
                    angle: Math.atan2(b.y - a.y, b.x - a.x),
                    segment: s,
                };
            }
            rest -= length;
        }
    }
    return {x: 0, y: 0, angle: 0, segment: 0};
}
