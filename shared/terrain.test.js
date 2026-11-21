import {describe, expect, it} from "vitest";
import {GRID_SIZE} from "./balancing.js";
import {
    cellHeight,
    cellSlope,
    decodeTerrarium,
    isWater,
    lonLatToPixel,
    sampleHeights,
    tilesForArea,
} from "./terrain.js";

describe("terrain", () => {
    it("decodes terrarium pixels", () => {
        expect(decodeTerrarium(128, 0, 0)).toBe(0);
        expect(decodeTerrarium(128, 100, 128)).toBe(100.5);
        expect(decodeTerrarium(127, 246, 0)).toBe(-10);
    });

    it("converts coordinates to tile pixels", () => {
        const p = lonLatToPixel(0, 0, 1);
        expect(p.x).toBeCloseTo(256);
        expect(p.y).toBeCloseTo(256);
        // Berlin at zoom 13 is in tile 4401/2686
        const berlin = lonLatToPixel(52.52, 13.405, 13);
        expect(Math.floor(berlin.x / 256)).toBe(4401);
        expect(Math.floor(berlin.y / 256)).toBe(2686);
    });

    it("needs only a few tiles for one field", () => {
        const tiles = tilesForArea(52.52, 13.405, 13);
        expect(tiles.length).toBeGreaterThan(0);
        expect(tiles.length).toBeLessThanOrEqual(4);
    });

    it("samples a corner grid and derives height and slope", () => {
        // a ramp that rises with x
        const heights = sampleHeights({lat: 50, lon: 8, zoom: 13, heightAt: (px) => px % 1000});
        expect(heights).toHaveLength((GRID_SIZE + 1) ** 2);
        expect(cellSlope(heights, 10, 10)).toBeGreaterThan(0);

        const flat = sampleHeights({lat: 50, lon: 8, zoom: 13, heightAt: () => 42});
        expect(cellHeight(flat, 5, 5)).toBe(42);
        expect(cellSlope(flat, 5, 5)).toBe(0);
        expect(isWater(flat, 5, 5)).toBe(false);

        const sea = sampleHeights({lat: 50, lon: 8, zoom: 13, heightAt: () => -3});
        expect(isWater(sea, 0, 0)).toBe(true);
    });
});
