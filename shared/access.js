import {BUILDINGS, GRID_SIZE} from "./balancing.js";
import {footprint, Occupancy} from "./grid.js";

// what people go to: homes, shops, offices, places to go and stations
const VISITED = ["city", "destination"];
const SIDES = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];

/**
 * Whether people have to be able to walk to a building.
 */
export function needsAccess(type) {
    const building = BUILDINGS[type];
    return VISITED.includes(building.category) || building.station != null;
}

/**
 * The buildings people can reach: they touch a road at a side, or a footpath that leads to a road.
 *
 * @param {Object[]} objects
 * @returns {Set<Object>} The buildings that need access and have it.
 */
export function accessibleBuildings(objects) {
    const occupancy = new Occupancy(objects);
    const at = (x, y) => occupancy.get(x, y)?.type;
    // footpaths count when a chain of them reaches a road
    const walkable = new Set();
    const queue = [];
    for (const object of objects) {
        if (object.type !== "road") continue;
        walkable.add(object.y * GRID_SIZE + object.x);
        queue.push(object);
    }
    while (queue.length > 0) {
        const cell = queue.pop();
        for (const [dx, dy] of SIDES) {
            const x = cell.x + dx;
            const y = cell.y + dy;
            if (at(x, y) !== "footpath" || walkable.has(y * GRID_SIZE + x)) continue;
            walkable.add(y * GRID_SIZE + x);
            queue.push({x, y});
        }
    }
    const result = new Set();
    for (const object of objects) {
        if (!needsAccess(object.type)) continue;
        const touches = footprint(object.type, object.x, object.y, object.rot).some((cell) =>
            SIDES.some(([dx, dy]) => {
                const x = cell.x + dx;
                return x >= 0 && x < GRID_SIZE && walkable.has((cell.y + dy) * GRID_SIZE + x);
            }),
        );
        if (touches) result.add(object);
    }
    return result;
}
