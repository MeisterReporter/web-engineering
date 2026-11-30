import {DRIVES, ENERGY, LAST_TECH_YEAR, START_YEAR, TECH_PROGRESS, YEAR_MINUTES} from "./balancing.js";

const YEAR_MS = YEAR_MINUTES * 60 * 1000;

/**
 * Year of a city: it starts in START_YEAR when the city is founded.
 *
 * @param {number} founded - Timestamp in ms.
 * @param {number} now - Timestamp in ms.
 */
export function gameYear(founded, now) {
    return START_YEAR + Math.max(Math.floor((now - founded) / YEAR_MS), 0);
}

/**
 * Timestamp when a year begins in a city.
 */
export function yearStart(founded, year) {
    return founded + (year - START_YEAR) * YEAR_MS;
}

function techYears(year) {
    return Math.min(Math.max(year, START_YEAR), LAST_TECH_YEAR) - START_YEAR;
}

/**
 * Price of one unit of the energy (l, kWh, kg) in a year. Fossil energy gets more expensive, power and
 * hydrogen cheaper.
 */
export function energyPrice(energy, year = START_YEAR) {
    const {price, trend} = ENERGY[energy];
    return price * (1 + trend) ** techYears(year);
}

/**
 * Newer technology needs less energy: factor on the lowest consumption manufacturers can build.
 */
export function techFactor(year = START_YEAR) {
    return (1 - TECH_PROGRESS) ** techYears(year);
}

export function driveAvailable(type, drive, year) {
    const entry = DRIVES[type]?.[drive];
    return entry != null && entry.year <= year;
}

export function availableDrives(type, year) {
    return Object.keys(DRIVES[type]).filter((drive) => driveAvailable(type, drive, year));
}

/**
 * Biggest fuselage of a plane with this drive, electric planes only get big over the years.
 *
 * @returns {number} 0 if there is none yet.
 */
export function maxFuselage(drive, year) {
    const sizes = DRIVES.plane[drive]?.fuselages;
    if (sizes == null) return 3;
    let max = 0;
    for (const [from, size] of Object.entries(sizes)) {
        if (year >= Number(from)) max = Math.max(max, size);
    }
    return max;
}

/**
 * New technology between two years (the first one not included), for the news of a city.
 *
 * @returns {{type: string, drive: string, year: number, fuselage?: number}[]}
 */
export function newTechnology(fromYear, toYear) {
    const news = [];
    for (const [type, drives] of Object.entries(DRIVES)) {
        for (const [drive, entry] of Object.entries(drives)) {
            if (entry.year > fromYear && entry.year <= toYear) news.push({type, drive, year: entry.year});
            for (const [from, fuselage] of Object.entries(entry.fuselages ?? {})) {
                const year = Number(from);
                if (year > entry.year && year > fromYear && year <= toYear) news.push({type, drive, year, fuselage});
            }
        }
    }
    return news.sort((a, b) => a.year - b.year);
}
