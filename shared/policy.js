import {BAN_OPINION, MANY_BANS, MORALE, POLICY, POLICY_LEVELS, SECURITY_OPINION} from "./balancing.js";
import {effectBonus} from "./effects.js";

const clamp = (value) => Math.min(Math.max(value, 0), 1);

/**
 * The policy of a company with all values, the ones that are not set are normal.
 *
 * @returns {{wage: number, bans: Object<string, boolean>, security: number}}
 */
export function companyPolicy(raw) {
    const bans = Object.fromEntries(POLICY.bans.map((ban) => [ban, raw?.bans?.[ban] === true]));
    return {wage: raw?.wage ?? 0, bans, security: raw?.security ?? 1};
}

/**
 * Checks a policy the player sets.
 */
export function checkPolicy(policy) {
    if (policy == null || typeof policy !== "object") return false;
    const {wage, bans, security} = policy;
    return (
        Number.isInteger(wage) &&
        wage >= POLICY.wage.min &&
        wage <= POLICY.wage.max &&
        Number.isInteger(security) &&
        security >= POLICY.security.min &&
        security <= POLICY.security.max &&
        bans != null &&
        typeof bans === "object" &&
        Object.entries(bans).every(([ban, on]) => POLICY.bans.includes(ban) && typeof on === "boolean")
    );
}

/** Level of the headquarters of a city, 0 without. */
export function headquartersLevel(objects) {
    return Math.max(0, ...objects.filter((o) => o.type === "headquarters").map((o) => o.level));
}

/**
 * The policy the player wants, as far as the headquarters allows it: the other parts stay as they were.
 *
 * @param {Object} current - The policy now.
 * @param {Object} wanted - Checked with checkPolicy.
 * @param {number} level - Level of the headquarters.
 */
export function allowedPolicy(current, wanted, level) {
    const policy = companyPolicy(current);
    const next = companyPolicy(wanted);
    for (const [part, needed] of Object.entries(POLICY_LEVELS)) {
        if (level >= needed) policy[part] = next[part];
    }
    return policy;
}

/**
 * Changes a policy by an answer to the newspaper (e.g. 10 % more wage), within the limits.
 */
export function changePolicy(raw, change) {
    const policy = companyPolicy(raw);
    if (change.wage != null)
        policy.wage = Math.min(Math.max(policy.wage + change.wage, POLICY.wage.min), POLICY.wage.max);
    if (change.security != null) {
        policy.security = Math.min(
            Math.max(policy.security + change.security, POLICY.security.min),
            POLICY.security.max,
        );
    }
    return policy;
}

export function banCount(policy) {
    return Object.values(policy.bans).filter(Boolean).length;
}

/**
 * Factor on all wages.
 */
export function wageFactor(policy) {
    return 1 + policy.wage / 100;
}

/**
 * Mood of the staff 0..1: more wage makes them happy, every ban is work. Below MORALE.strike they strike.
 */
export function staffMorale(policy, effects = []) {
    return clamp(
        MORALE.base + policy.wage * MORALE.perWage - banCount(policy) * MORALE.perBan + effectBonus(effects, "morale"),
    );
}

/**
 * What the public thinks of the company 0..1, 0.5 is normal. The security counts as much as there are
 * people for it (share 0..1).
 */
export function publicOpinion(policy, effects = [], securityShare = 1) {
    let opinion = 0.5;
    for (const [ban, on] of Object.entries(policy.bans)) if (on) opinion += BAN_OPINION[ban];
    opinion -= Math.max(banCount(policy) - MANY_BANS, 0) * 0.05;
    // without the people for it the security is lower than set
    const level = Math.round(policy.security * securityShare);
    opinion += SECURITY_OPINION[level];
    return clamp(opinion + effectBonus(effects, "opinion"));
}

/**
 * Security people the company needs for its level of security: per two lines.
 */
export function securityNeed(policy, lines) {
    return policy.security * Math.ceil(lines / 2);
}
