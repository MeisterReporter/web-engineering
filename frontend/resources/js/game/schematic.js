// Layout of the network plan like a printed one: the stations on a coarse grid, every connection only
// horizontal, vertical or at 45°, and lines that share a way next to each other.

/** Cells of the city per step of the plan. */
const SNAP = 2;
/** Space between lines that run next to each other, in steps of the plan. */
export const GAP = 0.6;
const ROUTING_ROUNDS = 3;
/** Ways closer than this run too close next to each other. */
const NEAR = 1.2;
const AROUND = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
];

/**
 * Puts the stations on the grid of the plan. Two stations never get the same place, the second one moves
 * to a free place next to it.
 *
 * @param {Map<number, {x: number, y: number}>} points - Middle of every station in the city.
 * @returns {Map<number, {x: number, y: number}>}
 */
export function snapStations(points) {
    const taken = new Set();
    const result = new Map();
    for (const [id, point] of points) {
        let x = Math.round(point.x / SNAP);
        let y = Math.round(point.y / SNAP);
        for (let ring = 1; taken.has(`${x},${y}`); ring++) {
            const free = AROUND.map(([dx, dy]) => [x + dx * ring, y + dy * ring]).find(
                ([fx, fy]) => !taken.has(`${fx},${fy}`),
            );
            if (free != null) [x, y] = free;
        }
        taken.add(`${x},${y}`);
        result.set(id, {x, y});
    }
    return result;
}

/**
 * The way between two stations with one bend: straight along the longer side, then at 45° to the end, or
 * first at 45° (diagonalFirst).
 */
export function octilinear(a, b, diagonalFirst = false) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const straight = Math.abs(Math.abs(dx) - Math.abs(dy));
    if (dx === 0 || dy === 0 || straight === 0) return [a, b];
    const along =
        Math.abs(dx) > Math.abs(dy) ? {x: Math.sign(dx) * straight, y: 0} : {x: 0, y: Math.sign(dy) * straight};
    const bend = diagonalFirst ? {x: b.x - along.x, y: b.y - along.y} : {x: a.x + along.x, y: a.y + along.y};
    return [a, bend, b];
}

/**
 * How long a way runs on or close next to other ways, in steps. Parallel pieces closer than NEAR count, so
 * also two ways that leave a station one step apart and then go on side by side.
 */
export function crowding(points, others) {
    let sum = 0;
    for (let i = 1; i < points.length; i++) {
        const p = points[i - 1];
        const q = points[i];
        const length = Math.hypot(q.x - p.x, q.y - p.y);
        if (length === 0) continue;
        const dx = (q.x - p.x) / length;
        const dy = (q.y - p.y) / length;
        const along = (point) => (point.x - p.x) * dx + (point.y - p.y) * dy;
        for (const other of others) {
            for (let j = 1; j < other.length; j++) {
                const r = other[j - 1];
                const s = other[j];
                if (Math.abs(dx * (s.y - r.y) - dy * (s.x - r.x)) > 1e-9) continue;
                if (Math.abs(dx * (r.y - p.y) - dy * (r.x - p.x)) >= NEAR) continue;
                const [from, to] = [along(r), along(s)].sort((x, y) => x - y);
                sum += Math.max(0, Math.min(to, length) - Math.max(from, 0));
            }
        }
    }
    return sum;
}

function normal(p, q) {
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const length = Math.hypot(dx, dy) || 1;
    return {x: -dy / length, y: dx / length};
}

/**
 * A line moved sideways by `distance`, the corners stay sharp (mitered).
 */
export function offsetPath(points, distance) {
    if (distance === 0) return points.map((p) => ({...p}));
    return points.map((point, i) => {
        const normals = [];
        if (i > 0) normals.push(normal(points[i - 1], point));
        if (i < points.length - 1) normals.push(normal(point, points[i + 1]));
        let mx = normals.reduce((sum, n) => sum + n.x, 0);
        let my = normals.reduce((sum, n) => sum + n.y, 0);
        const length = Math.hypot(mx, my) || 1;
        mx /= length;
        my /= length;
        const scale = 1 / Math.max(mx * normals[0].x + my * normals[0].y, 0.5);
        return {x: point.x + mx * distance * scale, y: point.y + my * distance * scale};
    });
}

/**
 * The whole plan: where the stations are, which lines stop there, and the way of every line.
 *
 * @param {Map<number, {x: number, y: number}>} points - Middle of every station in the city.
 * @param {{stops: number[]}[]} lines
 * @returns {{stations: Map<number, {x: number, y: number, lines: number[], direction: {x: number, y: number}}>,
 *            paths: {index: number, points: {x: number, y: number}[]}[]}}
 *          direction: where the first way leaves the station, the station mark lies across it.
 */
export function schematic(points, lines) {
    const places = snapStations(points);
    const stations = new Map([...places].map(([id, p]) => [id, {...p, lines: [], direction: null}]));
    // every way between two stations once, with the lines on it
    const ways = new Map();
    lines.forEach((line, index) => {
        const stops = line.stops.filter((id) => stations.has(id));
        stops.forEach((id, i) => {
            if (!stations.get(id).lines.includes(index)) stations.get(id).lines.push(index);
            if (i === 0) return;
            const [a, b] = [stops[i - 1], id].sort((x, y) => x - y);
            const key = `${a}-${b}`;
            if (!ways.has(key)) ways.set(key, {a, b, lines: [], points: null});
            if (!ways.get(key).lines.includes(index)) ways.get(key).lines.push(index);
        });
    });
    // of the two ways with one bend the one is taken that runs less close next to the other ways. A few
    // rounds, so every way sees all the others.
    const options = (way) =>
        [false, true].map((diagonal) => octilinear(places.get(way.a), places.get(way.b), diagonal));
    for (const way of ways.values()) way.points = options(way)[0];
    for (let round = 0; round < ROUTING_ROUNDS; round++) {
        for (const way of ways.values()) {
            const others = [...ways.values()].filter((other) => other !== way).map((other) => other.points);
            way.points = options(way).reduce(
                (best, option) => (crowding(option, others) < crowding(best, others) ? option : best),
                way.points,
            );
        }
    }
    for (const way of ways.values()) {
        for (const [id, from, to] of [
            [way.a, way.points[0], way.points[1]],
            [way.b, way.points.at(-1), way.points.at(-2)],
        ]) {
            const station = stations.get(id);
            station.direction ??= {x: Math.sign(to.x - from.x), y: Math.sign(to.y - from.y)};
        }
    }
    const paths = lines.map((line, index) => {
        const stops = line.stops.filter((id) => stations.has(id));
        const path = [];
        stops.forEach((id, i) => {
            if (i === 0) return;
            const previous = stops[i - 1];
            const way = ways.get([previous, id].sort((x, y) => x - y).join("-"));
            const slot = way.lines.indexOf(index);
            let part = offsetPath(way.points, (slot - (way.lines.length - 1) / 2) * GAP);
            if (way.a !== previous) part = part.reverse();
            // both ends stay, inside the station the line steps to its place on the next way
            path.push(...part);
        });
        return {index, points: path};
    });
    return {stations, paths};
}
