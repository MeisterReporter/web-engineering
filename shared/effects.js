/**
 * Effects of events: {key, value, type?, drives?, energy?, ac?}. The optional fields limit the effect to a
 * vehicle type, drives, an energy or vehicles with (true) or without (false) air condition.
 *
 * Keys with factors: demand, tourists, upkeep, income, energy, vehiclePrice.
 * Keys that are added: satisfaction.
 */

function matches(effect, target) {
    if (effect.type != null && effect.type !== target.type) return false;
    if (effect.drives != null && !effect.drives.includes(target.drive)) return false;
    if (effect.energy != null && effect.energy !== target.energy) return false;
    if (effect.ac != null && effect.ac !== target.ac) return false;
    return true;
}

/**
 * Product of all matching factors, 1 without effects.
 *
 * @param {Object[]} effects
 * @param {string} key
 * @param {{type?: string, drive?: string, energy?: string, ac?: boolean}} target
 */
export function effectFactor(effects, key, target = {}) {
    let factor = 1;
    for (const effect of effects ?? []) {
        if (effect.key === key && matches(effect, target)) factor *= effect.value;
    }
    return factor;
}

/**
 * Sum of all matching values, 0 without effects.
 */
export function effectBonus(effects, key, target = {}) {
    let bonus = 0;
    for (const effect of effects ?? []) {
        if (effect.key === key && matches(effect, target)) bonus += effect.value;
    }
    return bonus;
}
