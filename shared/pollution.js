import {BUILDINGS, DRIVES, GRID_SIZE} from "./balancing.js";
import {objectSize} from "./grid.js";
import {planLine} from "./lines.js";
import {designDrive} from "./vehicles.js";

// how far the exhaust of a building and of a road or rail spreads, in cells
const BUILDING_RADIUS = 6;
const TRACK_RADIUS = 2;
// exhaust of one dirty vehicle on a cell compared with the exhaust of a building
const VEHICLE_WEIGHT = 120;
// this much exhaust on a cell is the worst air
const LOCAL_SCALE = 6000;
// buses and trains drive through the streets, planes fly high above
const GROUND_TYPES = ["bus", "train"];

function spread(grid, cx, cy, amount, radius) {
    const r = Math.ceil(radius);
    for (let y = Math.max(Math.floor(cy - r), 0); y <= Math.min(cy + r, GRID_SIZE - 1); y++) {
        for (let x = Math.max(Math.floor(cx - r), 0); x <= Math.min(cx + r, GRID_SIZE - 1); x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            if (d >= radius) continue;
            grid[y * GRID_SIZE + x] += amount * (1 - d / radius) ** 2;
        }
    }
}

/**
 * How dirty the air is on every cell, 0 (clean) .. 1 (worst air): around power plants and factories and
 * along the roads and rails of diesel buses and steam trains.
 *
 * @param {Object[]} objects
 * @param {Object[]} lines - With `type` and `stops`.
 * @param {Object[]} vehicles - With `line_id` and `design`.
 * @returns {Float32Array} One value per cell, row by row.
 */
export function pollutionGrid(objects, lines, vehicles) {
    const grid = new Float32Array(GRID_SIZE * GRID_SIZE);
    for (const object of objects) {
        const emissions = BUILDINGS[object.type].emissions ?? 0;
        if (emissions === 0) continue;
        const [w, h] = objectSize(object.type, object.rot);
        const amount = emissions * (1 + 0.5 * ((object.level ?? 1) - 1));
        spread(grid, object.x + w / 2, object.y + h / 2, amount, BUILDING_RADIUS);
    }
    for (const line of lines) {
        if (!GROUND_TYPES.includes(line.type)) continue;
        const exhaust = vehicles
            .filter((v) => v.line_id === line.id)
            .reduce((sum, v) => sum + DRIVES[line.type][designDrive(v.design)].emissions, 0);
        if (exhaust === 0) continue;
        const {route} = planLine(objects, line.type, line.stops);
        if (route == null) continue;
        const cells = new Set();
        for (const path of route.segments) {
            for (const p of path) cells.add(`${Math.floor(p.x)},${Math.floor(p.y)}`);
        }
        for (const cell of cells) {
            const [x, y] = cell.split(",").map(Number);
            spread(grid, x + 0.5, y + 0.5, (exhaust * VEHICLE_WEIGHT) / Math.sqrt(cells.size), TRACK_RADIUS);
        }
    }
    for (let i = 0; i < grid.length; i++) grid[i] = Math.min(grid[i] / LOCAL_SCALE, 1);
    return grid;
}
