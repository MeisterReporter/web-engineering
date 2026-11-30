import {GAME_MINUTES_PER_SECOND, SIM_TICK, STOP_SECONDS} from "./balancing.js";
import {routePoint} from "./lines.js";
import {intervalAt, nextDeparture, timetableOrDefault} from "./timetable.js";
import {vehicleStats} from "./vehicles.js";

const MAX_WARMUP = 600;

/**
 * Seconds a vehicle needs for one round of the line, including the stops.
 */
export function cycleSeconds(route, speed) {
    const total = route.lengths.reduce((a, b) => a + b, 0);
    return total / speed + route.lengths.length * STOP_SECONDS;
}

/**
 * Game minutes from the departure at the first stop until a vehicle reaches every stop of the line.
 *
 * @returns {number[]} one value per stop, 0 for the first one
 */
export function stopMinutes(route, speed) {
    const minutes = [0];
    let seconds = 0;
    for (let i = 1; i < route.lengths.length; i++) {
        seconds += route.lengths[i - 1] / speed + STOP_SECONDS;
        minutes.push(seconds * GAME_MINUTES_PER_SECOND);
    }
    return minutes;
}

/**
 * Drives the vehicles of all lines by their timetables. The vehicles wait at the first stop until
 * the next departure, then drive one round. If no vehicle is free, the departure waits for the next one.
 * Used by the simulation and for the vehicles in normal play.
 */
export class Fleet {
    time = 0;
    vehicles = [];

    /**
     * @param {Object} options
     * @param {Object[]} options.lines - Lines with `route` (see planLine), `timetable` and `vehicles` (with design and cars).
     * @param {number} options.startMinute - Game minute of the day at time 0.
     * @param {boolean} [options.warmup] - Drive the time of one round before time 0, so the vehicles are spread.
     */
    constructor({lines, startMinute, warmup = true}) {
        this.startMinute = startMinute;
        this.lines = lines.map((line) => {
            const total = line.route.lengths.reduce((a, b) => a + b, 0);
            const stopDistances = [0];
            for (let i = 1; i < line.route.lengths.length; i++) {
                stopDistances.push(stopDistances[i - 1] + line.route.lengths[i - 1]);
            }
            const stats = line.vehicles.map((v) => vehicleStats(v.design, v.cars));
            const speed = stats.length > 0 ? Math.min(...stats.map((s) => s.speed)) : 1;
            const timetable = timetableOrDefault(line.timetable);
            const cycle = cycleSeconds(line.route, speed);
            const interval = intervalAt(timetable, startMinute) / GAME_MINUTES_PER_SECOND;
            return {
                ...line,
                timetable,
                total,
                stopDistances,
                speed,
                cycle,
                // average time between two vehicles at the start, used by the passenger routing
                headway: stats.length > 0 ? Math.max(interval, cycle / stats.length) : Infinity,
                idle: [],
                pending: false,
                next: 0,
            };
        });
        for (const line of this.lines) {
            line.vehicles.forEach((vehicle, index) => {
                const stats = vehicleStats(vehicle.design, vehicle.cars);
                const state = {
                    id: vehicle.id ?? index,
                    line,
                    type: line.type,
                    speed: stats.speed,
                    capacity: stats.capacity,
                    distance: 0,
                    nextStop: 0,
                    dwell: 0,
                    running: false,
                    passengers: [],
                    ...routePoint(line.route, 0),
                };
                this.vehicles.push(state);
                line.idle.push(state);
            });
        }

        const warmupSeconds = warmup ? Math.min(Math.max(0, ...this.lines.map((l) => l.cycle)), MAX_WARMUP) : 0;
        this.time = -warmupSeconds;
        for (const line of this.lines) {
            line.next = nextDeparture(line.timetable, this.minute);
        }
        while (this.time < 0) {
            this.step(Math.min(SIM_TICK, -this.time), null);
        }
        this.time = 0;
    }

    get minute() {
        return this.startMinute + this.time * GAME_MINUTES_PER_SECOND;
    }

    /**
     * @param {number} dt - Seconds.
     * @param {((vehicle: Object, stop: number) => void)|null} onStop - Called when a vehicle is at a stop
     *        (also at the first stop when it departs).
     */
    step(dt, onStop) {
        this.time += dt;
        const minute = this.minute;
        for (const line of this.lines) {
            while (minute >= line.next) {
                line.pending = true;
                line.next = nextDeparture(line.timetable, line.next + 1);
            }
            if (line.pending && line.idle.length > 0) {
                const vehicle = line.idle.shift();
                vehicle.running = true;
                vehicle.distance = 0;
                onStop?.(vehicle, 0);
                vehicle.dwell = STOP_SECONDS;
                vehicle.nextStop = 1 % line.stops.length;
                line.pending = false;
            }
        }
        for (const vehicle of this.vehicles) {
            if (!vehicle.running) continue;
            const line = vehicle.line;
            if (vehicle.dwell > 0) {
                vehicle.dwell -= dt;
                continue;
            }
            const target = line.stopDistances[vehicle.nextStop];
            const left = (target - vehicle.distance + line.total) % line.total || line.total;
            if (vehicle.speed * dt >= left) {
                vehicle.distance = target;
                onStop?.(vehicle, vehicle.nextStop);
                if (vehicle.nextStop === 0) {
                    // back at the first stop, waits for the next departure
                    vehicle.running = false;
                    line.idle.push(vehicle);
                } else {
                    vehicle.dwell = STOP_SECONDS;
                    vehicle.nextStop = (vehicle.nextStop + 1) % line.stops.length;
                }
            } else {
                vehicle.distance = (vehicle.distance + vehicle.speed * dt) % line.total;
            }
            Object.assign(vehicle, routePoint(line.route, vehicle.distance));
        }
    }
}
