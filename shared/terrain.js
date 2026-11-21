import {CELL_METERS, GRID_SIZE, SEA_LEVEL} from "./balancing.js";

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

export function isWater(heights, x, y) {
    return cellHeight(heights, x, y) <= SEA_LEVEL;
}

export function inBounds(x, y) {
    return x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE;
}
