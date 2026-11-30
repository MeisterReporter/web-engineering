import {GRID_SIZE, STOP_SECONDS, TRANSFER_SECONDS, VEHICLES, WALK_SPEED} from "./balancing.js";
import {footprint} from "./grid.js";
import {isWater} from "./terrain.js";

const CELLS = GRID_SIZE * GRID_SIZE;

/**
 * Min heap for the open list of A*.
 */
class Heap {
    items = [];

    push(node, priority) {
        const items = this.items;
        items.push({node, priority});
        let i = items.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (items[parent].priority <= items[i].priority) break;
            [items[parent], items[i]] = [items[i], items[parent]];
            i = parent;
        }
    }

    pop() {
        const items = this.items;
        const top = items[0];
        const last = items.pop();
        if (items.length > 0) {
            items[0] = last;
            let i = 0;
            for (;;) {
                const left = i * 2 + 1;
                const right = left + 1;
                let smallest = i;
                if (left < items.length && items[left].priority < items[smallest].priority) smallest = left;
                if (right < items.length && items[right].priority < items[smallest].priority) smallest = right;
                if (smallest === i) break;
                [items[smallest], items[i]] = [items[i], items[smallest]];
                i = smallest;
            }
        }
        return top.node;
    }

    get size() {
        return this.items.length;
    }
}

/**
 * @typedef {Object} Leg
 * @property {"walk"|"ride"} kind
 * @property {{x: number, y: number}[]} [cells] - walk: cell centers.
 * @property {number} [line] - ride: index into the line list of the network.
 * @property {number} [from] - ride: stop index where the passenger gets on.
 * @property {number} [to] - ride: stop index where the passenger gets off.
 */

/**
 * Graph for the passenger routing: every grid cell is a node (walking) and every stop of every line
 * that has vehicles. Paths are cached per start cell and target building.
 */
export class TransportNetwork {
    cache = new Map();

    /**
     * @param {Object} options
     * @param {import("./terrain.js").Field} options.field
     * @param {Object[]} options.objects
     * @param {{type: string, stops: number[], route: import("./lines.js").LineRoute, vehicles: number}[]} options.lines
     */
    constructor({field, objects, lines}) {
        this.lines = lines;
        this.objects = objects;

        // water can only be crossed on bridges
        this.walkable = new Uint8Array(CELLS);
        const bridges = new Set();
        for (const object of objects) {
            if (object.type === "road" || object.type === "rail") bridges.add(object.y * GRID_SIZE + object.x);
        }
        for (let i = 0; i < CELLS; i++) {
            this.walkable[i] = !isWater(field, i % GRID_SIZE, Math.floor(i / GRID_SIZE)) || bridges.has(i) ? 1 : 0;
        }

        // stop nodes come after the cell nodes
        this.stopNodes = [];
        this.boardAt = new Map();
        const byId = new Map(objects.map((o) => [o.id, o]));
        lines.forEach((line, lineIndex) => {
            if (line.vehicles <= 0) return;
            const speed = VEHICLES[line.type].speed;
            const total = line.route.lengths.reduce((a, b) => a + b, 0);
            const headway = total / speed / line.vehicles;
            line.stops.forEach((stopId, stopIndex) => {
                const node = CELLS + this.stopNodes.length;
                const cells = footprint(
                    byId.get(stopId).type,
                    byId.get(stopId).x,
                    byId.get(stopId).y,
                    byId.get(stopId).rot,
                )
                    .map((c) => c.y * GRID_SIZE + c.x)
                    .filter((c) => c >= 0 && c < CELLS);
                this.stopNodes.push({
                    line: lineIndex,
                    stop: stopIndex,
                    cells,
                    ride: line.route.lengths[stopIndex] / speed,
                });
                for (const cell of cells) {
                    if (!this.boardAt.has(cell)) this.boardAt.set(cell, []);
                    // waiting half the headway on average
                    this.boardAt.get(cell).push({node, cost: TRANSFER_SECONDS + headway / 2});
                }
            });
        });
        this.maxSpeed = Math.max(WALK_SPEED, ...lines.filter((l) => l.vehicles > 0).map((l) => VEHICLES[l.type].speed));
    }

    neighbours(node, visit) {
        if (node < CELLS) {
            const x = node % GRID_SIZE;
            const y = Math.floor(node / GRID_SIZE);
            if (x > 0 && this.walkable[node - 1]) visit(node - 1, 1 / WALK_SPEED);
            if (x < GRID_SIZE - 1 && this.walkable[node + 1]) visit(node + 1, 1 / WALK_SPEED);
            if (y > 0 && this.walkable[node - GRID_SIZE]) visit(node - GRID_SIZE, 1 / WALK_SPEED);
            if (y < GRID_SIZE - 1 && this.walkable[node + GRID_SIZE]) visit(node + GRID_SIZE, 1 / WALK_SPEED);
            for (const board of this.boardAt.get(node) ?? []) visit(board.node, board.cost);
            return;
        }
        const stop = this.stopNodes[node - CELLS];
        const line = this.lines[stop.line];
        // next stop of the same line, the stop nodes of a line are in a row
        const next = stop.stop + 1 < line.stops.length ? node + 1 : node - stop.stop;
        visit(next, stop.ride + STOP_SECONDS);
        for (const cell of stop.cells) visit(cell, 0);
    }

    /**
     * Fastest way from a cell to a building, as list of legs. Null if there is no way.
     *
     * @param {{x: number, y: number}} start
     * @param {Object} target - Building object.
     * @returns {Leg[]|null}
     */
    route(start, target) {
        const key = `${start.x},${start.y}>${target.id}`;
        if (!this.cache.has(key)) {
            this.cache.set(key, this.search(start, target));
        }
        return this.cache.get(key);
    }

    search(start, target) {
        const goal = new Set(footprint(target.type, target.x, target.y, target.rot).map((c) => c.y * GRID_SIZE + c.x));
        const tx = target.x;
        const ty = target.y;
        const nodes = CELLS + this.stopNodes.length;
        const cost = new Float64Array(nodes).fill(Infinity);
        const previous = new Int32Array(nodes).fill(-1);
        const heap = new Heap();
        const startNode = start.y * GRID_SIZE + start.x;
        const heuristic = (node) => {
            const cell = node < CELLS ? node : this.stopNodes[node - CELLS].cells[0];
            const x = cell % GRID_SIZE;
            const y = Math.floor(cell / GRID_SIZE);
            return Math.hypot(x - tx, y - ty) / this.maxSpeed;
        };
        cost[startNode] = 0;
        heap.push(startNode, heuristic(startNode));
        let found = -1;
        while (heap.size > 0) {
            const node = heap.pop();
            if (node < CELLS && goal.has(node)) {
                found = node;
                break;
            }
            this.neighbours(node, (next, step) => {
                const total = cost[node] + step;
                if (total < cost[next]) {
                    cost[next] = total;
                    previous[next] = node;
                    heap.push(next, total + heuristic(next));
                }
            });
        }
        if (found === -1) return null;

        const path = [];
        for (let node = found; node !== -1; node = previous[node]) path.push(node);
        path.reverse();
        return this.toLegs(path);
    }

    toLegs(path) {
        const legs = [];
        for (const node of path) {
            if (node < CELLS) {
                const cell = {x: (node % GRID_SIZE) + 0.5, y: Math.floor(node / GRID_SIZE) + 0.5};
                const last = legs.at(-1);
                if (last?.kind === "walk") last.cells.push(cell);
                else legs.push({kind: "walk", cells: [cell]});
                continue;
            }
            const stop = this.stopNodes[node - CELLS];
            const last = legs.at(-1);
            if (last?.kind === "ride" && last.line === stop.line) {
                last.to = stop.stop;
            } else {
                legs.push({kind: "ride", line: stop.line, from: stop.stop, to: stop.stop});
            }
        }
        // getting on and off at the same stop is no ride
        return legs.filter((leg) => leg.kind === "walk" || leg.from !== leg.to);
    }
}
