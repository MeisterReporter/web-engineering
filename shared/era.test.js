import {describe, expect, it} from "vitest";
import {DRIVES, START_YEAR, YEAR_MINUTES} from "./balancing.js";
import {availableDrives, energyPrice, gameYear, maxFuselage, newTechnology, techFactor, yearStart} from "./era.js";

const YEAR = YEAR_MINUTES * 60 * 1000;

describe("era", () => {
    it("counts the years from the founding of the city", () => {
        expect(gameYear(1000, 1000)).toBe(START_YEAR);
        expect(gameYear(1000, 1000 + 3.5 * YEAR)).toBe(START_YEAR + 3);
        expect(gameYear(1000, 0)).toBe(START_YEAR);
        expect(gameYear(0, yearStart(0, START_YEAR + 7))).toBe(START_YEAR + 7);
    });

    it("makes fossil energy more expensive and power cheaper", () => {
        expect(energyPrice("diesel", START_YEAR + 20)).toBeGreaterThan(energyPrice("diesel"));
        expect(energyPrice("power", START_YEAR + 20)).toBeLessThan(energyPrice("power"));
        expect(techFactor(START_YEAR + 30)).toBeLessThan(techFactor(START_YEAR));
    });

    it("unlocks drives and bigger electric planes over the years", () => {
        expect(availableDrives("train", START_YEAR)).not.toContain("maglev");
        expect(availableDrives("train", DRIVES.train.maglev.year)).toContain("maglev");
        expect(maxFuselage("electric", START_YEAR)).toBe(0);
        expect(maxFuselage("electric", 2050)).toBe(3);
        expect(maxFuselage("kerosene", START_YEAR)).toBe(3);

        const news = newTechnology(START_YEAR, 2050);
        expect(news.map((n) => n.year)).toEqual([...news.map((n) => n.year)].sort((a, b) => a - b));
        expect(news).toContainEqual({type: "bus", drive: "electric", year: DRIVES.bus.electric.year});
        expect(news.some((n) => n.drive === "electric" && n.fuselage === 3)).toBe(true);
        expect(newTechnology(2050, 2050)).toEqual([]);
    });
});
