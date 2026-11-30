import {describe, expect, it} from "vitest";
import {checkTimetable, gameMinute, intervalAt, nextDeparture} from "./timetable.js";

const timetable = [
    {from: 0, interval: 30},
    {from: 6, interval: 10},
    {from: 20, interval: 20},
];

describe("timetable", () => {
    it("validates the rows", () => {
        expect(checkTimetable(timetable)).toBe(null);
        expect(checkTimetable([])).toBe("invalid_timetable");
        expect(checkTimetable([{from: 1, interval: 10}])).toBe("invalid_timetable");
        expect(checkTimetable([{from: 0, interval: 1}])).toBe("invalid_timetable");
        expect(
            checkTimetable([
                {from: 0, interval: 10},
                {from: 0, interval: 20},
            ]),
        ).toBe("invalid_timetable");
    });

    it("finds the interval of an hour", () => {
        expect(intervalAt(timetable, 5 * 60 + 59)).toBe(30);
        expect(intervalAt(timetable, 6 * 60)).toBe(10);
        expect(intervalAt(timetable, 23 * 60)).toBe(20);
        expect(intervalAt(timetable, 24 * 60 + 7 * 60)).toBe(10);
    });

    it("finds the next departure, also over midnight", () => {
        expect(nextDeparture(timetable, 6 * 60 + 1)).toBe(6 * 60 + 10);
        expect(nextDeparture(timetable, 5 * 60 + 45)).toBe(6 * 60);
        expect(nextDeparture(timetable, 23 * 60 + 50)).toBe(24 * 60);
        expect(nextDeparture(timetable, -10)).toBe(0);
    });

    it("has a game clock", () => {
        expect(gameMinute(0)).toBe(0);
        expect(gameMinute(90 * 1000)).toBe(90);
        expect(gameMinute(1440 * 1000 + 5000)).toBe(5);
    });
});
