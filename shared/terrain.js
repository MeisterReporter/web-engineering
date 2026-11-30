import {CELL_METERS, GRID_SIZE, SEA_LEVEL, WATER_SHARE} from "./balancing.js";

const EARTH_CIRCUMFERENCE = 40075016.686;

/**
 * Decodes the height of a terrarium tile pixel.
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number} Height in meters.
 */
export function decodeTerrarium(r, g, b) {
    return r * 256 + g + b / 256 - 32768;
}

/**
 * Converts a coordinate into global pixel coordinates of the web mercator tiles at the given zoom.
 *
 * @param {number} lat
 * @param {number} lon
 * @param {number} zoom
 * @returns {{x: number, y: number}}
 */
export function lonLatToPixel(lat, lon, zoom) {
    const size = 256 * 2 ** zoom;
    const rad = (lat * Math.PI) / 180;
    return {
        x: ((lon + 180) / 360) * size,
        y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * size,
    };
}

export function metersPerPixel(lat, zoom) {
    return (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom);
}

/**
 * Returns the tiles that are needed to sample a playing field around the given center.
 *
 * @returns {{x: number, y: number}[]}
 */
export function tilesForArea(lat, lon, zoom) {
    const center = lonLatToPixel(lat, lon, zoom);
    const half = ((GRID_SIZE / 2 + 1) * CELL_METERS) / metersPerPixel(lat, zoom);
    const tiles = [];
    for (let ty = Math.floor((center.y - half) / 256); ty <= Math.floor((center.y + half) / 256); ty++) {
        for (let tx = Math.floor((center.x - half) / 256); tx <= Math.floor((center.x + half) / 256); tx++) {
            tiles.push({x: tx, y: ty});
        }
    }
    return tiles;
}

/**
 * Samples the heights of all grid corners ((GRID_SIZE + 1)² values, row by row).
 * The center of the field is the given coordinate. Uses bilinear interpolation between tile pixels.
 *
 * @param {Object} options
 * @param {number} options.lat
 * @param {number} options.lon
 * @param {number} options.zoom
 * @param {(px: number, py: number) => number} options.heightAt - Height of a global (integer) pixel.
 * @returns {number[]}
 */
export function sampleHeights({lat, lon, zoom, heightAt}) {
    const center = lonLatToPixel(lat, lon, zoom);
    const step = CELL_METERS / metersPerPixel(lat, zoom);
    const heights = [];
    for (let j = 0; j <= GRID_SIZE; j++) {
        for (let i = 0; i <= GRID_SIZE; i++) {
            const px = center.x + (i - GRID_SIZE / 2) * step;
            const py = center.y + (j - GRID_SIZE / 2) * step;
            const x0 = Math.floor(px);
            const y0 = Math.floor(py);
            const fx = px - x0;
            const fy = py - y0;
            const top = heightAt(x0, y0) * (1 - fx) + heightAt(x0 + 1, y0) * fx;
            const bottom = heightAt(x0, y0 + 1) * (1 - fx) + heightAt(x0 + 1, y0 + 1) * fx;
            // One decimal is more than enough and keeps the stored JSON small.
            heights.push(Math.round((top * (1 - fy) + bottom * fy) * 10) / 10);
        }
    }
    return heights;
}

function corners(heights, x, y) {
    const w = GRID_SIZE + 1;
    return [heights[y * w + x], heights[y * w + x + 1], heights[(y + 1) * w + x], heights[(y + 1) * w + x + 1]];
}

/** Average height of a cell in meters. */
export function cellHeight(heights, x, y) {
    const c = corners(heights, x, y);
    return (c[0] + c[1] + c[2] + c[3]) / 4;
}

/** Slope of a cell as height difference divided by the cell size. */
export function cellSlope(heights, x, y) {
    const c = corners(heights, x, y);
    return (Math.max(...c) - Math.min(...c)) / CELL_METERS;
}

/**
 * @typedef {Object} Field
 * @property {number[]} heights - Corner heights, see sampleHeights.
 * @property {number[]|null} [water] - 1 for every cell that is a river or lake, see detectWater.
 */

/**
 * A cell is water if it is below the sea level or was detected as river or lake.
 *
 * @param {Field} field
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function isWater(field, x, y) {
    return field.water?.[y * GRID_SIZE + x] === 1 || cellHeight(field.heights, x, y) <= SEA_LEVEL;
}

/** Water color of the OpenStreetMap tiles */
const MAP_WATER = [170, 211, 223];
const SAMPLES = 4;

/**
 * Finds rivers and lakes with the map tiles: a cell is water if most of its pixels have the water color.
 * The height data alone can't tell a river from a flat field.
 *
 * @param {Object} options
 * @param {number} options.lat
 * @param {number} options.lon
 * @param {number} options.zoom - Zoom of the map tiles.
 * @param {(px: number, py: number) => number[]} options.colorAt - RGB of a global pixel.
 * @returns {number[]} 0 or 1 per cell, row by row.
 */
export function detectWater({lat, lon, zoom, colorAt}) {
    const center = lonLatToPixel(lat, lon, zoom);
    const step = CELL_METERS / metersPerPixel(lat, zoom);
    const water = [];
    for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
            let hits = 0;
            for (let sy = 0; sy < SAMPLES; sy++) {
                for (let sx = 0; sx < SAMPLES; sx++) {
                    const px = center.x + (x - GRID_SIZE / 2 + (sx + 0.5) / SAMPLES) * step;
                    const py = center.y + (y - GRID_SIZE / 2 + (sy + 0.5) / SAMPLES) * step;
                    const [r, g, b] = colorAt(Math.floor(px), Math.floor(py));
                    // the tiles are antialiased, so the color is compared with a small tolerance
                    if (Math.abs(r - MAP_WATER[0]) + Math.abs(g - MAP_WATER[1]) + Math.abs(b - MAP_WATER[2]) < 12) {
                        hits++;
                    }
                }
            }
            water.push(hits >= SAMPLES * SAMPLES * WATER_SHARE ? 1 : 0);
        }
    }
    return water;
}

export function inBounds(x, y) {
    return x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE;
}
