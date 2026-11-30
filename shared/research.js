import {DRIVES, LAB_SPEED_PER_LEVEL, OWN_DESIGN, RESEARCH, VEHICLES} from "./balancing.js";
import {driveAvailable, techFactor} from "./era.js";
import {checkLayout, designPrice, vehicleCapacity} from "./vehicles.js";

// the parts of a layout, and what is used when a layout leaves one out
const SLOTS = {
    bus: ["front", "rear", "segments", "roof", "doubleDecker"],
    train: ["front", "roof", "doubleDecker"],
    plane: ["fuselage", "nose", "wing", "engine", "fin"],
};
const ALWAYS = {doubleDecker: [false], roof: [null]};

/**
 * What a company has researched and what is still running.
 *
 * @param {{tech: string, ready_at: number}[]} rows
 * @param {number} now
 * @returns {{done: Set<string>, running: {tech: string, ready_at: number}[]}}
 */
export function researchState(rows, now) {
    const done = new Set();
    const running = [];
    for (const row of rows) {
        if (row.ready_at <= now) done.add(row.tech);
        else running.push(row);
    }
    return {done, running};
}

/**
 * Why a tech can't be researched now, null when it can.
 *
 * @param {string} tech
 * @param {{done: Set<string>, running: Object[]}} state
 * @param {number} slots - How many can run at the same time (the level of the lab).
 * @returns {string|null} "invalid_request", "already_researched", "requires_research" or "lab_busy".
 */
export function researchProblem(tech, state, slots) {
    const entry = RESEARCH[tech];
    if (entry == null) return "invalid_request";
    if (state.done.has(tech) || state.running.some((r) => r.tech === tech)) return "already_researched";
    if (!entry.requires.every((required) => state.done.has(required))) return "requires_research";
    if (state.running.length >= slots) return "lab_busy";
    return null;
}

/**
 * Real milliseconds a research takes in a lab of a level.
 */
export function researchDuration(tech, labLevel = 1) {
    return (RESEARCH[tech].minutes * 60000) / (1 + LAB_SPEED_PER_LEVEL * (labLevel - 1));
}

/**
 * The parts and drives the lab can use for a vehicle type.
 *
 * @param {string} type
 * @param {Set<string>} done
 * @returns {Object<string, Array>} One list per slot of the layout and `drives`.
 */
export function labOptions(type, done) {
    const options = {drives: []};
    for (const slot of SLOTS[type]) options[slot] = [...(ALWAYS[slot] ?? [])];
    for (const tech of done) {
        for (const [key, values] of Object.entries(RESEARCH[tech]?.unlocks?.[type] ?? {})) {
            for (const value of values) if (!options[key].includes(value)) options[key].push(value);
        }
    }
    return options;
}

/**
 * Sum of the bonuses of all researched techs.
 */
export function labBonus(done) {
    const bonus = {speed: 0, consumption: 0, buildCost: 0, buildTime: 0};
    for (const tech of done) {
        for (const [key, value] of Object.entries(RESEARCH[tech]?.bonus ?? {})) bonus[key] += value;
    }
    return bonus;
}

/**
 * Why a draft can't be built with the research so far, null when it can.
 *
 * @returns {string|null} "invalid_layout", "drive_unavailable" or "requires_research".
 */
export function labProblem({type, drive, layout}, done, year) {
    if (VEHICLES[type] == null || DRIVES[type][drive] == null || !checkLayout(type, layout, drive)) {
        return "invalid_layout";
    }
    if (!driveAvailable(type, drive, year)) return "drive_unavailable";
    const options = labOptions(type, done);
    if (!options.drives.includes(drive)) return "requires_research";
    for (const slot of SLOTS[type]) {
        const value = layout[slot];
        if (slot === "segments") {
            if (![...value].every((segment) => options.segments.includes(segment))) return "requires_research";
        } else if (slot === "roof" && type === "bus") {
            if (!Object.values(value ?? {}).every((part) => options.roof.includes(part))) return "requires_research";
        } else if (!options[slot].includes(value ?? null)) {
            return "requires_research";
        }
    }
    return null;
}

/**
 * Values of an own design: speed and consumption from the drive, the shape and the research, the price
 * like a bought vehicle with these values. Material, the first vehicle and the development cost depend on it.
 *
 * @param {{name: string, type: string, drive: string, layout: Object}} draft
 * @param {Set<string>} done
 * @param {number} year
 * @returns {Object} A design (see vehicles.js) with material, firstCost, designFee and buildMinutes.
 */
export function labDesign({name, type, drive, layout}, done, year) {
    const reference = VEHICLES[type];
    const entry = DRIVES[type][drive];
    const bonus = labBonus(done);
    const capacity = vehicleCapacity({type, drive, layout}, reference.cars?.min ?? 1);
    let shape = 1;
    if (layout.doubleDecker) shape *= 0.95;
    if (type === "bus" && layout.front === 3) shape *= 1.03;
    if (type === "plane") {
        if (layout.nose === 2) shape *= 1.05;
        if (layout.engine === "prop") shape *= 0.7;
        if (layout.engine === "eprop") shape *= 0.6;
    }
    const maxSpeed = Math.round((entry.refSpeed ?? reference.refSpeed) * (1 + bonus.speed) * shape);
    const size = (capacity / reference.refCapacity) ** 0.5;
    const consumption =
        Math.round(
            entry.ref * techFactor(year) * (1 + bonus.consumption) * size * (layout.doubleDecker ? 1.1 : 1) * 100,
        ) / 100;
    const price = designPrice(type, {capacity, maxSpeed, consumption}, null, drive, year);
    const production = 1 + bonus.buildCost;
    return {
        type,
        drive,
        layout,
        name,
        manufacturer: null,
        own: true,
        // no year: other companies in other times can buy it, only the drive has to exist there
        maxSpeed,
        consumption,
        price,
        material: Math.round(price * OWN_DESIGN.material * production),
        firstCost: Math.round(price * OWN_DESIGN.first * production),
        designFee: Math.round(price * OWN_DESIGN.designFee),
        buildMinutes: Math.max(OWN_DESIGN.buildMinutes[type] * size * (1 + bonus.buildTime), 0.5),
    };
}

/**
 * What the next vehicle of an own design costs to build: the more were built, the cheaper, down to the
 * material.
 *
 * @param {Object} design - From labDesign.
 * @param {number} produced - How many were built before.
 */
export function unitCost(design, produced) {
    const learned = (produced + 1) ** -OWN_DESIGN.learning;
    return Math.round(design.material + (design.firstCost - design.material) * learned);
}

/**
 * The tech that unlocks a part or drive of a vehicle type, for the hints in the lab.
 *
 * @param {string} type
 * @param {string} slot - A slot of the layout or "drives".
 * @param {*} value
 * @returns {string|null}
 */
export function unlockingTech(type, slot, value) {
    const entry = Object.entries(RESEARCH).find(([, tech]) => tech.unlocks?.[type]?.[slot]?.includes(value));
    return entry?.[0] ?? null;
}

/**
 * Group of a tech for the research list: the vehicle type it is for, or what it improves.
 */
export function techGroup(tech) {
    const entry = RESEARCH[tech];
    if (entry.bonus != null)
        return entry.bonus.buildCost != null || entry.bonus.buildTime != null ? "production" : "performance";
    return Object.keys(entry.unlocks)[0];
}
