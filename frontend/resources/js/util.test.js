import {describe, expect, it} from "vitest";
import {createLinearGradient, hexToRgba} from "./util.js";

describe("hexToRgba", () => {
    it("parses long and short hex colors", () => {
        expect(hexToRgba("#ff8800")).toEqual({r: 255, g: 136, b: 0, a: 1});
        expect(hexToRgba("f80")).toEqual({r: 255, g: 136, b: 0, a: 1});
        expect(hexToRgba("#ff880080").a).toBeCloseTo(0.5, 2);
    });

    it("rejects invalid input", () => {
        expect(() => hexToRgba("#zzz")).toThrow();
        expect(() => hexToRgba(42)).toThrow(TypeError);
    });
});

describe("createLinearGradient", () => {
    it("returns the stop colors at both ends", () => {
        const colorAt = createLinearGradient({
            start: {x: 0, y: 0},
            angleDeg: 90,
            colors: [
                {r: 0, g: 0, b: 0, a: 1},
                {r: 255, g: 255, b: 255, a: 1},
            ],
            width: 10,
            height: 10,
        });
        expect(colorAt(0, 5).r).toBeCloseTo(0);
        expect(colorAt(10, 5).r).toBeCloseTo(255);
        expect(colorAt(5, 5).r).toBeCloseTo(127.5);
    });
});
