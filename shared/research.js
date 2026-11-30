import {LAB_SPEED_PER_LEVEL, OWN_DESIGN, RESEARCH} from "./balancing.js";
import {buildMinutes, buildPrice, buildProblem, buildStats} from "./parts.js";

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
 * The parts the lab can use for a vehicle type, and whether a second floor can be built.
 *
 * @param {string} type
 * @param {Set<string>} done
 * @returns {{parts: Set<string>, stacking: boolean}}
 */
export function labOptions(type, done) {
    const options = {parts: new Set(), stacking: false};
    for (const tech of done) {
        const unlocks = RESEARCH[tech]?.unlocks?.[type];
        if (unlocks == null) continue;
        for (const part of unlocks.parts ?? []) options.parts.add(part);
        options.stacking ||= unlocks.stacking === true;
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
 * Why a built vehicle can't be released with the research so far, null when it can. See buildProblem.
 */
export function labProblem(draft, done, year) {
    return buildProblem(draft, labOptions(draft.type, done), year);
}

/**
 * Values of an own design from its parts, the price like a bought vehicle with these values. Material, the
 * first vehicle and the development cost depend on it.
 *
 * @param {{name: string, type: string, parts: Object[]}} draft
 * @param {Set<string>} done
 * @param {number} year
 * @returns {Object} A design (see vehicles.js) with material, firstCost, designFee and buildMinutes.
 */
export function labDesign({name, type, parts}, done, year) {
    const bonus = labBonus(done);
    const stats = buildStats(type, parts, bonus, year);
    const price = buildPrice(type, stats, year);
    const production = 1 + bonus.buildCost;
    return {
        type,
        drive: stats.drive,
        parts,
        name,
        manufacturer: null,
        own: true,
        // no year: other companies in other times can buy it, only the drive has to exist there
        maxSpeed: stats.maxSpeed,
        consumption: stats.consumption,
        price,
        material: Math.round(price * OWN_DESIGN.material * production),
        firstCost: Math.round(price * OWN_DESIGN.first * production),
        designFee: Math.round(price * OWN_DESIGN.designFee),
        buildMinutes: buildMinutes(type, parts, bonus),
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
 * The tech that unlocks a part of the builder (or "stacking", the second floor), for the hints in the lab.
 *
 * @returns {string|null}
 */
export function unlockingTech(type, part) {
    const entry = Object.entries(RESEARCH).find(([, tech]) => {
        const unlocks = tech.unlocks?.[type];
        return part === "stacking" ? unlocks?.stacking === true : unlocks?.parts?.includes(part);
    });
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
