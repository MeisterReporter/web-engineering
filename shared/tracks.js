import {BUILDINGS} from "./balancing.js";

// points of a quarter circle per cell of radius
const ARC_STEPS = 6;

/**
 * Turns an offset from the center of a square clockwise by quarter turns, like the models in the game.
 */
function turn(dx, dy, rot) {
    let x = dx;
    let y = dy;
    for (let i = 0; i < ((rot % 4) + 4) % 4; i++) [x, y] = [-y, x];
    return {x, y};
}

/**
 * Way through a curve piece. Without rotation the curve comes in from the west in the last row and leaves
 * to the north in the last column, as a quarter circle around the north west corner. It fills all its cells.
 *
 * @param {Object} object - Curve object (building with `curve`).
 * @returns {{points: {x: number, y: number}[], ends: {x: number, y: number}[]}} points along the arc from the
 *          first end to the second, ends: the cells outside the curve that connect to it.
 */
export function curveGeometry(object) {
    const size = BUILDINGS[object.type].curve;
    const half = size / 2;
    const center = {x: object.x + half, y: object.y + half};
    const place = (dx, dy) => {
        const p = turn(dx, dy, object.rot ?? 0);
        return {x: center.x + p.x, y: center.y + p.y};
    };
    const radius = size - 0.5;
    const points = [];
    const steps = ARC_STEPS * size;
    for (let i = 0; i <= steps; i++) {
        const angle = (Math.PI / 2) * (1 - i / steps);
        points.push(place(-half + radius * Math.cos(angle), -half + radius * Math.sin(angle)));
    }
    const cell = (p) => ({x: Math.floor(p.x), y: Math.floor(p.y)});
    const ends = [cell(place(-half - 0.5, half - 0.5)), cell(place(half - 0.5, -half - 0.5))];
    return {points, ends};
}

export function isCurve(object) {
    return object != null && BUILDINGS[object.type].curve != null;
}

/**
 * Rounds the right angles of a way over cell centers with quarter circles, so vehicles drive around the
 * corner instead of turning on the spot. The first and the last point stay.
 *
 * @param {{x: number, y: number}[]} points
 * @returns {{x: number, y: number}[]}
 */
export function roundCorners(points) {
    const result = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
        const a = points[i - 1];
        const p = points[i];
        const b = points[i + 1];
        const d1 = {x: p.x - a.x, y: p.y - a.y};
        const d2 = {x: b.x - p.x, y: b.y - p.y};
        const step = (d) => Math.abs(d.x) + Math.abs(d.y) === 1 && (d.x === 0 || d.y === 0);
        // only corners between two neighbouring cells
        if (!step(d1) || !step(d2) || d1.x * d2.x + d1.y * d2.y !== 0) {
            result.push(p);
            continue;
        }
        const from = {x: p.x - d1.x / 2, y: p.y - d1.y / 2};
        const corner = {x: from.x + d2.x / 2, y: from.y + d2.y / 2};
        for (let s = 0; s <= ARC_STEPS; s++) {
            const t = (s / ARC_STEPS) * (Math.PI / 2);
            // from the edge we come in, around the corner, to the edge we leave
            result.push({
                x: corner.x - (d2.x / 2) * Math.cos(t) + (d1.x / 2) * Math.sin(t),
                y: corner.y - (d2.y / 2) * Math.cos(t) + (d1.y / 2) * Math.sin(t),
            });
        }
    }
    result.push(points.at(-1));
    return result;
}
