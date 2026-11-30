import {BUILDINGS, LEVEL_BONUS} from "./balancing.js";
import {objectSize} from "./grid.js";

function center(object) {
    const [w, h] = objectSize(object.type, object.rot);
    return {x: object.x + w / 2, y: object.y + h / 2};
}

/**
 * Checks if a building is in range of the power grid of a power plant (or doesn't need power at all).
 *
 * @param {import("./grid.js").GridObject[]} objects - All objects of the city.
 * @param {import("./grid.js").GridObject} object
 * @returns {boolean}
 */
export function isSupplied(objects, object) {
    if (!(BUILDINGS[object.type].powerUse > 0)) return true;
    const c = center(object);
    return objects.some((other) => {
        const range = BUILDINGS[other.type].supply;
        if (range == null) return false;
        const o = center(other);
        return Math.hypot(o.x - c.x, o.y - c.y) <= range * (1 + LEVEL_BONUS.supply * ((other.level ?? 1) - 1));
    });
}
