import {DEFAULT_TIMETABLE, GAME_MINUTES_PER_SECOND, MAX_TIMETABLE_ROWS, TIMETABLE_INTERVAL} from "./balancing.js";

const DAY = 24 * 60;

/**
 * @typedef {{from: number, interval: number}[]} Timetable
 * Rows sorted by `from` (hour of the day, the first row starts at 0). `interval` is the time between
 * two departures at the first stop in game minutes, valid until the next row starts.
 */

/**
 * Minute of the day in the game. All players share the same clock.
 *
 * @param {number} now - Timestamp in ms.
 * @returns {number} 0..1439
 */
export function gameMinute(now) {
    return Math.floor((now / 1000) * GAME_MINUTES_PER_SECOND) % DAY;
}

/**
 * @returns {string|null} Error code.
 */
export function checkTimetable(rows) {
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_TIMETABLE_ROWS) return "invalid_timetable";
    let last = -1;
    for (const row of rows) {
        if (row == null || !Number.isInteger(row.from) || !Number.isInteger(row.interval)) return "invalid_timetable";
        if (row.from <= last || row.from > 23) return "invalid_timetable";
        if (row.interval < TIMETABLE_INTERVAL[0] || row.interval > TIMETABLE_INTERVAL[1]) return "invalid_timetable";
        last = row.from;
    }
    return rows[0].from === 0 ? null : "invalid_timetable";
}

export function timetableOrDefault(rows) {
    return checkTimetable(rows) == null ? rows : DEFAULT_TIMETABLE;
}

/**
 * Departure interval at a minute of the day.
 */
export function intervalAt(timetable, minute) {
    const hour = Math.floor((((minute % DAY) + DAY) % DAY) / 60);
    let interval = timetable[0].interval;
    for (const row of timetable) {
        if (row.from <= hour) interval = row.interval;
    }
    return interval;
}

/**
 * First departure at or after a minute. Minutes may be outside of 0..1439, the result is on the same scale.
 *
 * @param {Timetable} timetable
 * @param {number} minute
 * @returns {number}
 */
export function nextDeparture(timetable, minute) {
    const dayStart = Math.floor(minute / DAY) * DAY;
    for (let day = dayStart; day <= dayStart + DAY; day += DAY) {
        for (let i = 0; i < timetable.length; i++) {
            const start = day + timetable[i].from * 60;
            const end = day + (i + 1 < timetable.length ? timetable[i + 1].from * 60 : DAY);
            if (end <= minute) continue;
            const interval = timetable[i].interval;
            const steps = Math.max(Math.ceil((minute - start) / interval), 0);
            const departure = start + steps * interval;
            if (departure < end) return departure;
        }
    }
    // can't happen with a valid timetable
    return minute + timetable[0].interval;
}
