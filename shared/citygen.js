import {
    BUILDINGS,
    CITYGEN_COMMERCIAL_CHANCE,
    CITYGEN_COMMERCIAL_RADIUS,
    CITYGEN_SMALL_CHANCE,
    CITYGEN_MAIN_ROAD,
    CITYGEN_PLANT_DISTANCE,
    CITYGEN_SIDE_ROAD,
    CITYGEN_SIDE_ROAD_GAP,
    CITYGEN_SUPPLY_MARGIN,
    CITYGEN_ZONE_CHANCE,
    GRID_SIZE,
} from "./balancing.js";
import {buildingCenter} from "./buildings.js";
import {checkPlacement, Occupancy} from "./grid.js";
import {PowerGrid} from "./powergrid.js";
import {createRandom, randomInt} from "./random.js";

const DIRECTIONS = [
    {x: 0, y: -1},
    {x: 1, y: 0},
    {x: 0, y: 1},
    {x: -1, y: 0},
];

function findCenter(field, occupancy) {
    // spiral search for the buildable cell closest to the middle
    const mid = GRID_SIZE / 2;
    for (let r = 0; r < GRID_SIZE / 2; r++) {
        for (let y = mid - r; y <= mid + r; y++) {
            for (let x = mid - r; x <= mid + r; x++) {
                if (Math.max(Math.abs(x - mid), Math.abs(y - mid)) !== r) continue;
                if (checkPlacement({field, occupancy, type: "residential", x, y, rot: 0}).error == null) {
                    return {x, y};
                }
            }
        }
    }
    return null;
}

/**
 * The place of the town hall: facing a road, as close to the center as it gets, where the power reaches if
 * possible.
 *
 * @param {import("./terrain.js").Field} field
 * @param {Object[]} objects - What is there already.
 * @param {{x: number, y: number}} center
 * @returns {{type: string, x: number, y: number, rot: number}|null}
 */
export function townHallSpot(field, objects, center) {
    const occupancy = new Occupancy(objects);
    const grid = new PowerGrid(objects);
    const [w, h] = BUILDINGS.town_hall.size;
    const spots = [];
    for (const road of objects.filter((o) => o.type === "road")) {
        // on each side of the road and facing it, like the zones (rotation 0 faces south)
        for (const [dx, dy, rot] of [
            [0, -h, 0],
            [1, 0, 1],
            [0, 1, 2],
            [-w, 0, 3],
        ]) {
            const spot = {type: "town_hall", x: road.x + dx, y: road.y + dy, rot};
            if (checkPlacement({field, occupancy, ...spot}).error != null) continue;
            const c = buildingCenter(spot);
            const score = Math.hypot(c.x - center.x, c.y - center.y) + (grid.supplied(spot) ? 0 : GRID_SIZE);
            spots.push({...spot, score});
        }
    }
    if (spots.length === 0) return null;
    const best = spots.reduce((a, b) => (b.score < a.score ? b : a));
    return {type: best.type, x: best.x, y: best.y, rot: best.rot};
}

/**
 * Generates the start of a city: roads, residential and commercial zones along them and one power plant
 * with a substation in the middle that supply them. Only depends on the field and the seed, so the same place and seed gives the same city.
 *
 * @param {import("./terrain.js").Field} field
 * @param {number} seed
 * @returns {{type: string, x: number, y: number, rot: number}[]} Objects without ids.
 */
export function generateCity(field, seed) {
    const random = createRandom(seed);
    const occupancy = new Occupancy();
    const objects = [];

    const place = (type, x, y, rot = 0) => {
        if (checkPlacement({field, occupancy, type, x, y, rot}).error != null) return false;
        // no generated bridges, the player has to build them
        const object = {type, x, y, rot};
        occupancy.add(object);
        objects.push(object);
        return true;
    };
    const canRoad = (x, y) => {
        const check = checkPlacement({field, occupancy, type: "road", x, y, rot: 0});
        return check.error == null && check.bridges === 0;
    };

    const center = findCenter(field, occupancy);
    if (center == null) return objects;

    /**
     * Lays a cable under the roads from a road cell to the next road that is already on the grid: one with a
     * cable or next to the plant or a substation.
     */
    const layCable = (from) => {
        const isRoad = (x, y) => occupancy.get(x, y)?.type === "road";
        const onGrid = (cell) =>
            occupancy.under(cell.x, cell.y)?.type === "power_cable" ||
            DIRECTIONS.some((d) => {
                const next = occupancy.get(cell.x + d.x, cell.y + d.y);
                return (
                    next != null &&
                    (next.type === "power_plant" || next.type === "substation") &&
                    next !== from.substation
                );
            });
        const previous = new Map([[from.y * GRID_SIZE + from.x, null]]);
        const queue = [from];
        while (queue.length > 0) {
            const cell = queue.shift();
            if (onGrid(cell)) {
                for (let at = cell; at != null; at = previous.get(at.y * GRID_SIZE + at.x)) {
                    if (occupancy.under(at.x, at.y) == null) place("power_cable", at.x, at.y);
                }
                return;
            }
            for (const d of DIRECTIONS) {
                const next = {x: cell.x + d.x, y: cell.y + d.y};
                const key = next.y * GRID_SIZE + next.x;
                if (previous.has(key) || !isRoad(next.x, next.y)) continue;
                previous.set(key, cell);
                queue.push(next);
            }
        }
    };

    /**
     * Substations along the roads until every road is in reach of one, each connected to the plant by a cable
     * under the roads. Starts in the middle of the city.
     */
    const supplyRoads = () => {
        const feeders = () =>
            objects
                .filter((o) => BUILDINGS[o.type].supply != null)
                .map((o) => ({...buildingCenter(o), radius: BUILDINGS[o.type].supply}));
        const covered = (road, list) =>
            list.some((f) => Math.hypot(f.x - road.x - 0.5, f.y - road.y - 0.5) <= f.radius - CITYGEN_SUPPLY_MARGIN);
        const byDistance = objects
            .filter((o) => o.type === "road")
            .sort((a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y));
        for (const road of byDistance) {
            if (covered(road, feeders())) continue;
            const side = DIRECTIONS.find((d) => place("substation", road.x + d.x, road.y + d.y));
            if (side == null) continue;
            layCable({x: road.x, y: road.y, substation: objects.at(-1)});
        }
    };
    const roadEnds = [];
    const buildRoad = (start, direction, length) => {
        let {x, y} = start;
        const cells = [];
        for (let i = 0; i < length; i++) {
            x += direction.x;
            y += direction.y;
            if (occupancy.get(x, y)?.type === "road") continue;
            if (!canRoad(x, y)) break;
            place("road", x, y);
            cells.push({x, y});
        }
        if (cells.length > 0) roadEnds.push(cells.at(-1));
        return cells;
    };

    place("road", center.x, center.y);
    const mainRoads = DIRECTIONS.map((direction) => ({
        direction,
        cells: buildRoad(center, direction, randomInt(random, ...CITYGEN_MAIN_ROAD)),
    }));

    for (const main of mainRoads) {
        let next = randomInt(random, ...CITYGEN_SIDE_ROAD_GAP);
        for (let i = 0; i < main.cells.length; i++) {
            if (i !== next) continue;
            next += randomInt(random, ...CITYGEN_SIDE_ROAD_GAP);
            // perpendicular to the main road, sometimes on both sides
            const left = {x: main.direction.y, y: -main.direction.x};
            const right = {x: -main.direction.y, y: main.direction.x};
            const sides = random() < 0.5 ? [left, right] : [random() < 0.5 ? left : right];
            for (const side of sides) {
                buildRoad(main.cells[i], side, randomInt(random, ...CITYGEN_SIDE_ROAD));
            }
        }
    }

    // Power plant next to the road that is closest to the preferred distance from the center
    const [pw, ph] = BUILDINGS.power_plant.size;
    const plantSpots = [];
    for (const road of objects.filter((o) => o.type === "road")) {
        const distance = Math.hypot(road.x - center.x, road.y - center.y);
        for (const [dx, dy] of [
            [1, 0],
            [-pw, 0],
            [0, 1],
            [0, -ph],
            [1, -1],
            [-pw, -1],
        ]) {
            plantSpots.push({
                x: road.x + dx,
                y: road.y + dy,
                score: Math.abs(distance - CITYGEN_PLANT_DISTANCE) + random(),
            });
        }
    }
    plantSpots.sort((a, b) => a.score - b.score);
    for (const spot of plantSpots) {
        if (place("power_plant", spot.x, spot.y)) break;
    }
    if (objects.some((o) => o.type === "power_plant")) supplyRoads();
    const hall = townHallSpot(field, objects, center);
    if (hall != null) place(hall.type, hall.x, hall.y, hall.rot);

    // Zones on free cells next to roads, but only where the power reaches
    const grid = new PowerGrid(objects);
    const roads = objects.filter((o) => o.type === "road");
    for (const road of roads) {
        for (const direction of DIRECTIONS) {
            const x = road.x + direction.x;
            const y = road.y + direction.y;
            if (occupancy.get(x, y) != null || random() > CITYGEN_ZONE_CHANCE) continue;
            const distance = Math.hypot(x - center.x, y - center.y);
            const commercialChance =
                distance < CITYGEN_COMMERCIAL_RADIUS
                    ? CITYGEN_COMMERCIAL_CHANCE.center
                    : CITYGEN_COMMERCIAL_CHANCE.outside;
            // rotation 0 faces south, so this way the building always faces the road
            const rot = DIRECTIONS.indexOf(direction);
            let type = random() < commercialChance ? "commercial" : "residential";
            // a few small houses at the edge and small shops in between
            if (type === "residential" && distance > CITYGEN_COMMERCIAL_RADIUS && random() < CITYGEN_SMALL_CHANCE) {
                type = "house_small";
            } else if (type === "commercial" && random() < CITYGEN_SMALL_CHANCE) {
                type = random() < 0.5 ? "kiosk" : "hairdresser";
            }
            if (!grid.supplied({type, x, y, rot})) continue;
            place(type, x, y, rot);
        }
    }

    return objects;
}
