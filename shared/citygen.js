import {
    BUILDINGS,
    CITYGEN_COMMERCIAL_CHANCE,
    CITYGEN_COMMERCIAL_RADIUS,
    CITYGEN_SMALL_CHANCE,
    CITYGEN_MAIN_ROAD,
    CITYGEN_PLANT_DISTANCE,
    CITYGEN_SIDE_ROAD,
    CITYGEN_SIDE_ROAD_GAP,
    CITYGEN_ZONE_CHANCE,
    GRID_SIZE,
} from "./balancing.js";
import {checkPlacement, Occupancy} from "./grid.js";
import {createRandom, randomInt} from "./random.js";
import {isSupplied} from "./supply.js";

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
 * Generates the start of a city: roads, residential and commercial zones along them and one power plant
 * that supplies them. Only depends on the field and the seed, so the same place and seed gives the same city.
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

    // Zones on free cells next to roads, but only where the power plant reaches
    const plants = objects.filter((o) => o.type === "power_plant");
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
            if (!isSupplied(plants, {type, x, y, rot})) continue;
            place(type, x, y, rot);
        }
    }

    return objects;
}
