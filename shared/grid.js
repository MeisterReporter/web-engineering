import {BUILDINGS, GRID_SIZE, MAX_SLOPE_BUILDING} from "./balancing.js";
import {cellSlope, inBounds, isWater} from "./terrain.js";

/**
 * @typedef {Object} GridObject
 * @property {number} id
 * @property {string} type - Key of BUILDINGS.
 * @property {number} x - Top left cell.
 * @property {number} y
 * @property {number} rot - 0..3, rotation in 90° steps. Odd rotations swap width and depth.
 * @property {number} level
 */

/**
 * Size of an object in cells, taking the rotation into account.
 *
 * @returns {[number, number]}
 */
export function objectSize(type, rot) {
    const [w, h] = BUILDINGS[type].size;
    return rot % 2 === 1 ? [h, w] : [w, h];
}

/**
 * All cells covered by an object.
 *
 * @returns {{x: number, y: number}[]}
 */
export function footprint(type, x, y, rot) {
    const [w, h] = objectSize(type, rot);
    const cells = [];
    for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
            cells.push({x: x + dx, y: y + dy});
        }
    }
    return cells;
}

/**
 * Occupancy map of the grid. Each entry is the object on that cell or null.
 */
export class Occupancy {
    constructor(objects = []) {
        this.cells = new Array(GRID_SIZE * GRID_SIZE).fill(null);
        for (const object of objects) this.add(object);
    }

    add(object) {
        for (const cell of footprint(object.type, object.x, object.y, object.rot)) {
            this.cells[cell.y * GRID_SIZE + cell.x] = object;
        }
    }

    remove(object) {
        for (const cell of footprint(object.type, object.x, object.y, object.rot)) {
            if (this.cells[cell.y * GRID_SIZE + cell.x] === object) {
                this.cells[cell.y * GRID_SIZE + cell.x] = null;
            }
        }
    }

    get(x, y) {
        if (!inBounds(x, y)) return null;
        return this.cells[y * GRID_SIZE + x];
    }
}

/**
 * Checks if an object can be placed. Roads and rails may cross water as bridge.
 *
 * @param {Object} options
 * @param {import("./terrain.js").Field} options.field
 * @param {Occupancy} options.occupancy
 * @param {string} options.type
 * @param {number} options.x
 * @param {number} options.y
 * @param {number} options.rot
 * @returns {{error: string|null, bridges: number}} error code and the number of bridge cells.
 */
export function checkPlacement({field, occupancy, type, x, y, rot}) {
    const building = BUILDINGS[type];
    if (building == null) return {error: "unknown_type", bridges: 0};
    const maxSlope = building.maxSlope ?? MAX_SLOPE_BUILDING;
    let bridges = 0;
    for (const cell of footprint(type, x, y, rot)) {
        if (!inBounds(cell.x, cell.y)) return {error: "out_of_bounds", bridges};
        if (occupancy.get(cell.x, cell.y) != null) return {error: "occupied", bridges};
        if (isWater(field, cell.x, cell.y)) {
            // curves can't be bridges
            if (building.track == null || building.curve != null) return {error: "water", bridges};
            bridges++;
            // the slope of the sea floor doesn't matter for a bridge
            continue;
        }
        if (cellSlope(field.heights, cell.x, cell.y) > maxSlope) return {error: "too_steep", bridges};
    }
    if (building.nearWater && !touchesWater(field, type, x, y, rot)) return {error: "needs_water", bridges};
    return {error: null, bridges};
}

/**
 * Whether a cell next to the footprint is water, for hydro power.
 */
export function touchesWater(field, type, x, y, rot) {
    const [w, h] = objectSize(type, rot);
    for (let cy = y - 1; cy <= y + h; cy++) {
        for (let cx = x - 1; cx <= x + w; cx++) {
            const inside = cx >= x && cx < x + w && cy >= y && cy < y + h;
            if (!inside && inBounds(cx, cy) && isWater(field, cx, cy)) return true;
        }
    }
    return false;
}
