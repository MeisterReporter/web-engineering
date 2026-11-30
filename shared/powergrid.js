import {BUILDINGS, DRIVES, GRID_SIZE, VEHICLES} from "./balancing.js";
import {buildingCenter, buildingStats} from "./buildings.js";
import {footprint} from "./grid.js";
import {planLine} from "./lines.js";
import {designDrive} from "./vehicles.js";

// electric trains that take the power from the wire over the whole route, and those that charge at a stop
const CATENARY = ["electric", "maglev", "hyperloop"];
const CHARGING = ["battery"];
// half of the eight neighbours, the other half is found from the other cell
const NEIGHBOURS = [
    [1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
];

/**
 * Whether a building belongs to the power grid: wires, substations, power plants and storage.
 */
export function isGridPart(type) {
    const building = BUILDINGS[type];
    return (
        building.wire != null ||
        building.supply != null ||
        building.railSupply != null ||
        (building.production ?? 0) > 0 ||
        (building.storage ?? 0) > 0
    );
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The power grids of a city. Everything that touches at a side or a corner (or lies in the same cell, like a
 * cable under a mast) is connected. Power plants and storage only count when their grid reaches the people through a
 * substation, and a substation only gives power when there is a plant in its grid.
 */
export class PowerGrid {
    /**
     * @param {Object[]} objects - All objects of the city.
     */
    constructor(objects) {
        const parts = objects.filter((o) => isGridPart(o.type));
        const parent = parts.map((_, i) => i);
        const find = (i) => {
            while (parent[i] !== i) {
                parent[i] = parent[parent[i]];
                i = parent[i];
            }
            return i;
        };
        const cells = new Map();
        parts.forEach((part, i) => {
            for (const cell of footprint(part.type, part.x, part.y, part.rot)) {
                const key = cell.y * GRID_SIZE + cell.x;
                if (!cells.has(key)) cells.set(key, []);
                cells.get(key).push(i);
            }
        });
        for (const [key, here] of cells) {
            const x = key % GRID_SIZE;
            const y = Math.floor(key / GRID_SIZE);
            const near = NEIGHBOURS.flatMap(([dx, dy]) =>
                x + dx >= 0 && x + dx < GRID_SIZE ? (cells.get((y + dy) * GRID_SIZE + x + dx) ?? []) : [],
            );
            for (const other of [...here, ...near]) parent[find(other)] = find(here[0]);
        }

        this.networks = new Map();
        this.networkOf = new Map();
        parts.forEach((part, i) => {
            const root = find(i);
            if (!this.networks.has(root)) {
                this.networks.set(root, {production: 0, storage: 0, feeders: false, parts: []});
            }
            const network = this.networks.get(root);
            const stats = buildingStats(part.type, part.level);
            network.parts.push(part);
            network.production += stats.production;
            network.storage += stats.storage;
            network.feeders ||= stats.supply > 0 || stats.railSupply > 0;
            this.networkOf.set(part, network);
        });

        // substations of grids with power, with their reach
        this.feeders = [];
        this.railFeeders = [];
        for (const part of parts) {
            if (this.networkOf.get(part).production <= 0) continue;
            const stats = buildingStats(part.type, part.level);
            const at = buildingCenter(part);
            if (stats.supply > 0) this.feeders.push({object: part, at, radius: stats.supply});
            if (stats.railSupply > 0) this.railFeeders.push({object: part, at, radius: stats.railSupply});
        }
    }

    /**
     * Whether a power plant or storage gives its power to the city: its grid has a substation.
     */
    connected(object) {
        return this.networkOf.get(object)?.feeders ?? false;
    }

    /**
     * Whether a building is in reach of a substation with power, no matter if it needs power.
     */
    inReach(object) {
        const at = buildingCenter(object);
        return this.feeders.some((feeder) => distance(feeder.at, at) <= feeder.radius);
    }

    /**
     * Whether a building that needs power gets it. Buildings without a need are always supplied.
     */
    supplied(object) {
        if (!(BUILDINGS[object.type].powerUse > 0)) return true;
        return this.inReach(object);
    }

    /**
     * Whether the rails of a cell (or a point) have power for electric trains.
     */
    railPowered(point) {
        return this.railFeeders.some((feeder) => distance(feeder.at, point) <= feeder.radius);
    }

    /**
     * Why an electric vehicle can't drive on a line, null when it can (or doesn't need power from the grid).
     *
     * @param {Object[]} objects
     * @param {Object} line - With type and stops.
     * @param {Object} design
     * @returns {string|null} "no_depot_power": electric buses and planes charge in the depot (or airport),
     *          "no_rail_power": the rails have no power everywhere, "no_charging": battery trains need power at
     *          one of the stops at least.
     */
    problem(objects, line, design) {
        const drive = designDrive(design);
        if (DRIVES[line.type][drive].energy !== "power") return null;
        if (line.type !== "train") {
            const depot = VEHICLES[line.type].depot;
            return objects.some((o) => o.type === depot && this.inReach(o)) ? null : "no_depot_power";
        }
        if (CHARGING.includes(drive)) {
            const stops = objects.filter((o) => line.stops.includes(o.id));
            return stops.some((stop) => this.railPowered(buildingCenter(stop))) ? null : "no_charging";
        }
        if (CATENARY.includes(drive)) {
            const route = this.route(objects, line);
            if (route == null) return null;
            return route.every((p) => this.railPowered(p)) ? null : "no_rail_power";
        }
        return null;
    }

    /** Middle of every cell a line runs through. */
    route(objects, line) {
        const {route} = planLine(objects, line.type, line.stops);
        if (route == null) return null;
        const cells = new Map();
        for (const path of route.segments) {
            for (const p of path) {
                const x = Math.floor(p.x);
                const y = Math.floor(p.y);
                cells.set(y * GRID_SIZE + x, {x: x + 0.5, y: y + 0.5});
            }
        }
        return [...cells.values()];
    }

    /**
     * Vehicles on a line that stand still because their power is missing.
     *
     * @param {Object[]} objects
     * @param {Object[]} lines
     * @param {Object[]} vehicles - With line_id and design.
     * @returns {Set<Object>}
     */
    standing(objects, lines, vehicles) {
        const result = new Set();
        const problems = new Map();
        for (const vehicle of vehicles) {
            const line = lines.find((l) => l.id === vehicle.line_id);
            if (line == null) continue;
            const key = `${line.id}:${designDrive(vehicle.design)}`;
            if (!problems.has(key)) problems.set(key, this.problem(objects, line, vehicle.design));
            if (problems.get(key) != null) result.add(vehicle);
        }
        return result;
    }
}
