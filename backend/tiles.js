import fs from "fs";
import path from "path";
import {PNG} from "pngjs";
import {decodeTerrarium, detectWater, sampleHeights, tilesForArea} from "../shared/terrain.js";
import {TILE_ZOOM, WATER_MAP_ZOOM} from "../shared/balancing.js";

const TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const MAP_URL = "https://tile.openstreetmap.org";
// the OSM tile servers want a user agent that names the application
const USER_AGENT = "oepnv-empire/1.0";
const MEMORY_CACHE_SIZE = 64;

/**
 * Loads terrarium tiles from AWS and caches them on disk and (decoded) in memory.
 */
export class TileLoader {
    memory = new Map();

    /**
     * @param {Object} options
     * @param {string|null} options.cacheDir - Folder for the png files, null disables the disk cache.
     * @param {(url: string) => Promise<Buffer>} [options.download] - Replaced in the tests.
     */
    constructor({cacheDir, download}) {
        this.cacheDir = cacheDir;
        this.download =
            download ??
            (async (url) => {
                const response = await fetch(url, {headers: {"User-Agent": USER_AGENT}});
                if (!response.ok) throw new Error("TileLoader: download failed with " + response.status + ", " + url);
                return Buffer.from(await response.arrayBuffer());
            });
    }

    /**
     * Returns the png of a tile, from the disk cache if possible.
     *
     * @returns {Promise<Buffer>}
     */
    async png(z, x, y) {
        const file = this.cacheDir == null ? null : path.join(this.cacheDir, `${z}`, `${x}`, `${y}.png`);
        return this.cached(`${TILE_URL}/${z}/${x}/${y}.png`, file);
    }

    /**
     * Returns a png from the disk cache or downloads it.
     */
    async cached(url, file) {
        if (file != null && fs.existsSync(file)) {
            return fs.promises.readFile(file);
        }
        const buffer = await this.download(url);
        if (file != null) {
            await fs.promises.mkdir(path.dirname(file), {recursive: true});
            await fs.promises.writeFile(file, buffer);
        }
        return buffer;
    }

    /**
     * Map tile of OpenStreetMap, decoded. Only used to find water.
     */
    async mapTile(z, x, y) {
        const key = `map/${z}/${x}/${y}`;
        if (this.memory.has(key)) {
            return this.memory.get(key);
        }
        const file = this.cacheDir == null ? null : path.join(this.cacheDir, "..", "map", `${z}`, `${x}`, `${y}.png`);
        const png = PNG.sync.read(await this.cached(`${MAP_URL}/${z}/${x}/${y}.png`, file));
        this.remember(key, png);
        return png;
    }

    remember(key, value) {
        this.memory.set(key, value);
        if (this.memory.size > MEMORY_CACHE_SIZE) {
            this.memory.delete(this.memory.keys().next().value);
        }
    }

    /**
     * Rivers and lakes of the field around lat/lon, see detectWater.
     *
     * @returns {Promise<number[]>}
     */
    async water(lat, lon) {
        const tiles = new Map();
        for (const tile of tilesForArea(lat, lon, WATER_MAP_ZOOM)) {
            tiles.set(`${tile.x}/${tile.y}`, await this.mapTile(WATER_MAP_ZOOM, tile.x, tile.y));
        }
        return detectWater({
            lat,
            lon,
            zoom: WATER_MAP_ZOOM,
            colorAt: (px, py) => {
                const png = tiles.get(`${Math.floor(px / 256)}/${Math.floor(py / 256)}`);
                if (png == null) return [0, 0, 0];
                const i = ((py & 255) * png.width + (px & 255)) * 4;
                return [png.data[i], png.data[i + 1], png.data[i + 2]];
            },
        });
    }

    /**
     * Returns the decoded heights of a tile as Float32Array (256 * 256).
     */
    async heights(z, x, y) {
        const key = `${z}/${x}/${y}`;
        if (this.memory.has(key)) {
            return this.memory.get(key);
        }
        const png = PNG.sync.read(await this.png(z, x, y));
        const heights = new Float32Array(png.width * png.height);
        for (let i = 0; i < heights.length; i++) {
            heights[i] = decodeTerrarium(png.data[i * 4], png.data[i * 4 + 1], png.data[i * 4 + 2]);
        }
        this.remember(key, heights);
        return heights;
    }

    /**
     * Loads everything needed for the field around lat/lon and returns the corner heights.
     *
     * @returns {Promise<number[]>}
     */
    async field(lat, lon) {
        const tiles = new Map();
        for (const tile of tilesForArea(lat, lon, TILE_ZOOM)) {
            tiles.set(`${tile.x}/${tile.y}`, await this.heights(TILE_ZOOM, tile.x, tile.y));
        }
        return sampleHeights({
            lat,
            lon,
            zoom: TILE_ZOOM,
            heightAt: (px, py) => {
                const tile = tiles.get(`${Math.floor(px / 256)}/${Math.floor(py / 256)}`);
                // Can only happen right at the border of the sampled area
                if (tile == null) return 0;
                return tile[(py & 255) * 256 + (px & 255)];
            },
        });
    }
}
