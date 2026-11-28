import {
    BUILDINGS,
    FUN_DAMPING,
    GRID_SIZE,
    GROUP_SIZES,
    HEALTH_THRESHOLD,
    HEALTH_WEIGHTS,
    LATE_DAMAGE,
    NETWORK_HEALTH_SHARE,
    OVERLOAD_DAMAGE,
    PASSENGER_BUDGET,
    PASSENGERS,
    SIM_TICK,
    STOP_SECONDS,
    TEST_SECONDS,
    VEHICLES,
    WAIT_DAMAGE,
    WALK_SPEED,
} from "./balancing.js";
import {buildingStats} from "./buildings.js";
import {objectSize} from "./grid.js";
import {planLine, routePoint} from "./lines.js";
import {createRandom, pick} from "./random.js";
import {TransportNetwork} from "./routing.js";
import {isWater} from "./terrain.js";

export const TEST_TICKS = Math.round(TEST_SECONDS / SIM_TICK);
const TICKS_PER_SECOND = Math.round(1 / SIM_TICK);
// passengers start to get annoyed after waiting this long at a stop
const WAIT_GRACE = 10;

/**
 * @typedef {Object} PassengerGroup
 * @property {number} tick - Tick at which the group is placed.
 * @property {string} type - Key of PASSENGERS.
 * @property {number} x - Cell.
 * @property {number} y
 * @property {number} count - One of GROUP_SIZES.
 */

/**
 * @typedef {Object} SimulationResult
 * @property {boolean} defenderWon
 * @property {number} ticks - Number of simulated ticks.
 * @property {number[]} history - Total health (0..1) once per second.
 * @property {number} health - Total health at the end.
 * @property {number} spawned
 * @property {number} arrived
 */

/**
 * Cost of a list of groups in budget points.
 */
export function inputCost(inputs) {
    return inputs.reduce((sum, input) => sum + PASSENGERS[input.type].cost * input.count, 0);
}

/**
 * Checks the attacker inputs before they are simulated on the server.
 *
 * @param {PassengerGroup[]} inputs
 * @param {number[]} heights
 * @returns {string|null} Error code.
 */
export function validateInputs(inputs, heights) {
    if (!Array.isArray(inputs) || inputs.length > 200) return "invalid_inputs";
    let lastTick = 0;
    for (const input of inputs) {
        if (input == null || PASSENGERS[input.type] == null || !GROUP_SIZES.includes(input.count)) {
            return "invalid_inputs";
        }
        if (![input.tick, input.x, input.y].every(Number.isInteger)) return "invalid_inputs";
        if (input.tick < lastTick || input.tick >= TEST_TICKS) return "invalid_inputs";
        if (input.x < 0 || input.y < 0 || input.x >= GRID_SIZE || input.y >= GRID_SIZE) return "invalid_inputs";
        if (isWater(heights, input.x, input.y)) return "invalid_inputs";
        lastTick = input.tick;
    }
    if (inputCost(inputs) > PASSENGER_BUDGET) return "over_budget";
    return null;
}

function center(object) {
    const [w, h] = objectSize(object.type, object.rot);
    return {x: object.x + w / 2, y: object.y + h / 2};
}

/**
 * Deterministic stability test. Runs in the browser (step by step, rendered) and on the server
 * (all at once, to check the result). Same city, seed and inputs always give the same result.
 */
export class Simulation {
    tick = 0;
    done = false;
    result = null;
    passengers = [];
    spawns = [];
    inputs = [];
    history = [];
    spawned = 0;
    arrived = 0;

    /**
     * @param {Object} options
     * @param {{heights: number[], objects: Object[], lines: Object[], vehicles: Object[]}} options.city
     * @param {number} options.seed
     */
    constructor({city, seed}) {
        this.random = createRandom(seed);
        this.objects = city.objects;

        this.buildings = [];
        this.buildingById = new Map();
        let weightedMax = 0;
        for (const object of city.objects) {
            const stats = buildingStats(object.type, object.level);
            if (stats.health <= 0) continue;
            const building = {
                object,
                center: center(object),
                max: stats.health,
                health: stats.health,
                capacity: stats.capacity,
                fun: stats.fun,
                weight: HEALTH_WEIGHTS[BUILDINGS[object.type].category] * stats.health,
                visitors: 0,
                waiting: 0,
            };
            weightedMax += building.weight;
            this.buildings.push(building);
            this.buildingById.set(object.id, building);
        }
        this.network = {max: weightedMax * NETWORK_HEALTH_SHARE, health: weightedMax * NETWORK_HEALTH_SHARE};
        this.weightedMax = weightedMax + this.network.max;

        this.lines = [];
        for (const line of city.lines) {
            const {route} = planLine(city.objects, line.type, line.stops);
            if (route == null) continue;
            const total = route.lengths.reduce((a, b) => a + b, 0);
            const stopDistances = [0];
            for (let i = 1; i < route.lengths.length; i++) {
                stopDistances.push(stopDistances[i - 1] + route.lengths[i - 1]);
            }
            const vehicles = city.vehicles.filter((v) => v.line_id === line.id).length;
            this.lines.push({...line, route, total, stopDistances, vehicles, queues: line.stops.map(() => [])});
        }

        this.vehicles = [];
        for (const line of this.lines) {
            for (let k = 0; k < line.vehicles; k++) {
                const distance = (k / line.vehicles) * line.total;
                let nextStop = line.stopDistances.findIndex((d) => d >= distance);
                if (nextStop === -1) nextStop = 0;
                this.vehicles.push({
                    line,
                    distance,
                    nextStop,
                    dwell: 0,
                    passengers: [],
                    type: line.type,
                    ...routePoint(line.route, distance),
                });
            }
        }

        this.routes = new TransportNetwork({heights: city.heights, objects: city.objects, lines: this.lines});
    }

    /**
     * Adds a passenger group. Groups are applied at their tick, so in the browser `tick` should be
     * the current `simulation.tick`.
     *
     * @param {PassengerGroup} group
     */
    addGroup(group) {
        this.inputs.push(group);
    }

    get totalHealth() {
        let sum = this.network.health;
        for (const building of this.buildings) {
            sum += (building.health / building.max) * building.weight;
        }
        return this.weightedMax > 0 ? sum / this.weightedMax : 1;
    }

    findTarget(type, start) {
        const ofTypes = (...types) => this.buildings.filter((b) => types.includes(b.object.type));
        let candidates = [];
        if (type === "commuter") {
            candidates = ofTypes("commercial", "industrial");
        } else if (type === "tourist") {
            candidates = ofTypes("hotel", "museum", "park", "stadium");
        } else if (type === "fans") {
            const venues = ofTypes("stadium", "park", "museum");
            if (venues.length > 0) {
                const best = venues.reduce((a, b) => (b.capacity > a.capacity ? b : a));
                return best.object;
            }
            const stations = this.buildings.filter((b) => BUILDINGS[b.object.type].station != null);
            if (stations.length > 0) {
                const distance = (b) => Math.hypot(b.center.x - start.x, b.center.y - start.y);
                return stations.reduce((a, b) => (distance(b) < distance(a) ? b : a)).object;
            }
        } else if (type === "business") {
            candidates = ofTypes("airport");
            if (candidates.length === 0) candidates = ofTypes("train_station");
        }
        if (candidates.length === 0) candidates = ofTypes("commercial", "industrial", "residential");
        if (candidates.length === 0) return null;
        return pick(this.random, candidates).object;
    }

    applyInputs() {
        for (const group of this.inputs) {
            if (group.tick !== this.tick) continue;
            const type = PASSENGERS[group.type];
            const airports = this.buildings.filter((b) => b.object.type === "airport");
            for (let i = 0; i < group.count; i++) {
                let start = {x: group.x, y: group.y};
                if (type.airportChance && airports.length > 0 && this.random() < type.airportChance) {
                    const airport = pick(this.random, airports).object;
                    start = {x: airport.x, y: airport.y};
                }
                const delay = Math.floor(this.random() * type.spread * TICKS_PER_SECOND);
                this.spawns.push({tick: this.tick + delay, type: group.type, start});
            }
        }
        const due = this.spawns.filter((s) => s.tick <= this.tick);
        this.spawns = this.spawns.filter((s) => s.tick > this.tick);
        for (const spawn of due) this.spawn(spawn);
    }

    spawn({type, start}) {
        this.spawned++;
        const target = this.findTarget(type, start);
        const legs = target == null ? null : this.routes.route(start, target);
        const passenger = {
            id: this.spawned,
            type,
            target,
            legs,
            leg: 0,
            cell: 0,
            progress: 0,
            x: start.x + 0.5,
            y: start.y + 0.5,
            state: "walk",
            since: this.tick,
            started: this.tick,
        };
        if (legs == null) {
            // nowhere to go, counts as a passenger that never arrived
            const p = PASSENGERS[type];
            this.network.health = Math.max(this.network.health - p.patience * p.impatience * LATE_DAMAGE, 0);
            return;
        }
        this.passengers.push(passenger);
        this.nextLeg(passenger, false);
    }

    /**
     * Starts the current leg of a passenger, or lets it arrive if there are no legs left.
     */
    nextLeg(passenger, advance = true) {
        if (advance) {
            passenger.leg++;
            passenger.cell = 0;
            passenger.progress = 0;
        }
        const leg = passenger.legs[passenger.leg];
        if (leg == null) {
            this.arrive(passenger);
            return;
        }
        if (leg.kind === "walk") {
            passenger.state = "walk";
            passenger.x = leg.cells[0].x;
            passenger.y = leg.cells[0].y;
            return;
        }
        const line = this.lines[leg.line];
        const station = this.buildingById.get(line.stops[leg.from]);
        passenger.state = "wait";
        passenger.since = this.tick;
        passenger.station = station;
        passenger.x = station.center.x;
        passenger.y = station.center.y;
        station.waiting++;
        line.queues[leg.from].push(passenger);
    }

    arrive(passenger) {
        const type = PASSENGERS[passenger.type];
        const building = this.buildingById.get(passenger.target.id);
        const late = (this.tick - passenger.started) * SIM_TICK - type.patience;
        if (late > 0) {
            const damping = 1 - building.fun * FUN_DAMPING;
            this.network.health = Math.max(this.network.health - late * type.impatience * LATE_DAMAGE * damping, 0);
        }
        this.arrived++;
        passenger.state = "visit";
        passenger.since = this.tick;
        passenger.x = building.center.x;
        passenger.y = building.center.y;
        passenger.building = building;
        building.visitors++;
    }

    movePassengers() {
        const step = WALK_SPEED * SIM_TICK;
        for (const passenger of this.passengers) {
            if (passenger.state === "walk") {
                const cells = passenger.legs[passenger.leg].cells;
                let rest = step;
                while (rest > 0 && passenger.cell < cells.length - 1) {
                    const left = 1 - passenger.progress;
                    if (rest >= left) {
                        rest -= left;
                        passenger.cell++;
                        passenger.progress = 0;
                    } else {
                        passenger.progress += rest;
                        rest = 0;
                    }
                    const from = cells[passenger.cell];
                    const to = cells[Math.min(passenger.cell + 1, cells.length - 1)];
                    passenger.x = from.x + (to.x - from.x) * passenger.progress;
                    passenger.y = from.y + (to.y - from.y) * passenger.progress;
                }
                if (passenger.cell >= cells.length - 1) {
                    this.nextLeg(passenger);
                }
            } else if (passenger.state === "visit") {
                if ((this.tick - passenger.since) * SIM_TICK >= PASSENGERS[passenger.type].dwell) {
                    passenger.state = "done";
                    passenger.building.visitors--;
                }
            }
        }
        if (this.tick % TICKS_PER_SECOND === 0) {
            this.passengers = this.passengers.filter((p) => p.state !== "done");
        }
    }

    moveVehicles() {
        for (const vehicle of this.vehicles) {
            const line = vehicle.line;
            if (vehicle.dwell > 0) {
                vehicle.dwell -= SIM_TICK;
                continue;
            }
            const speed = VEHICLES[line.type].speed;
            const stopDistance = line.stopDistances[vehicle.nextStop];
            const left = (stopDistance - vehicle.distance + line.total) % line.total;
            if (speed * SIM_TICK >= left) {
                vehicle.distance = stopDistance;
                this.stopAt(vehicle, vehicle.nextStop);
                vehicle.nextStop = (vehicle.nextStop + 1) % line.stops.length;
                vehicle.dwell = STOP_SECONDS;
            } else {
                vehicle.distance = (vehicle.distance + speed * SIM_TICK) % line.total;
            }
            Object.assign(vehicle, routePoint(line.route, vehicle.distance));
            for (const passenger of vehicle.passengers) {
                passenger.x = vehicle.x;
                passenger.y = vehicle.y;
            }
        }
    }

    stopAt(vehicle, stop) {
        const line = vehicle.line;
        const staying = [];
        for (const passenger of vehicle.passengers) {
            if (passenger.legs[passenger.leg].to === stop) {
                this.nextLeg(passenger);
            } else {
                staying.push(passenger);
            }
        }
        vehicle.passengers = staying;

        const queue = line.queues[stop];
        const capacity = VEHICLES[line.type].capacity;
        while (queue.length > 0 && vehicle.passengers.length < capacity) {
            const passenger = queue.shift();
            passenger.station.waiting--;
            passenger.station = null;
            passenger.state = "ride";
            vehicle.passengers.push(passenger);
        }
    }

    damageBuildings() {
        const waitDamage = new Map();
        for (const line of this.lines) {
            line.queues.forEach((queue) => {
                for (const passenger of queue) {
                    const waited = (this.tick - passenger.since) * SIM_TICK;
                    if (waited <= WAIT_GRACE) continue;
                    const station = passenger.station;
                    waitDamage.set(station, (waitDamage.get(station) ?? 0) + PASSENGERS[passenger.type].impatience);
                }
            });
        }
        for (const building of this.buildings) {
            const over = Math.max(building.waiting + building.visitors - building.capacity, 0);
            const damage = over * OVERLOAD_DAMAGE + (waitDamage.get(building) ?? 0) * WAIT_DAMAGE;
            if (damage > 0) {
                building.health = Math.max(building.health - damage * SIM_TICK * (1 - building.fun * FUN_DAMPING), 0);
            }
        }
    }

    /**
     * Simulates one tick.
     */
    step() {
        if (this.done) return;
        this.applyInputs();
        this.moveVehicles();
        this.movePassengers();
        this.damageBuildings();

        const health = this.totalHealth;
        if (this.tick % TICKS_PER_SECOND === 0) {
            this.history.push(Math.round(health * 1000) / 1000);
        }
        this.tick++;
        if (health < HEALTH_THRESHOLD || this.tick >= TEST_TICKS) {
            this.done = true;
            this.result = {
                defenderWon: health >= HEALTH_THRESHOLD,
                ticks: this.tick,
                history: this.history,
                health: Math.round(health * 1000) / 1000,
                spawned: this.spawned,
                arrived: this.arrived,
            };
        }
    }
}

/**
 * Runs a complete test at once, used by the server and the tests.
 *
 * @param {Object} options
 * @param {Object} options.city
 * @param {number} options.seed
 * @param {PassengerGroup[]} options.inputs
 * @returns {SimulationResult}
 */
export function runSimulation({city, seed, inputs}) {
    const simulation = new Simulation({city, seed});
    for (const input of inputs) simulation.addGroup(input);
    while (!simulation.done) simulation.step();
    return simulation.result;
}
