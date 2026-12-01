import * as THREE from "three";
import {DRIVES} from "@shared/balancing.js";
import {Fleet} from "@shared/fleet.js";
import {planLine, routePoint} from "@shared/lines.js";
import {PowerGrid} from "@shared/powergrid.js";
import {gameMinute} from "@shared/timetable.js";
import {staffing} from "@shared/staff.js";
import {designDrive, vehicleCapacity} from "@shared/vehicles.js";
import {smokeLook} from "./effects.js";
import {themeColor} from "./theme.js";
import {buildVehicle} from "./vehiclemodel.js";

const LINE_COLORS = {bus: "--color-bus", train: "--color-train", plane: "--color-plane"};
// Planes fly a bit above the city
const PLANE_HEIGHT = 4;
// exhaust per km of the dirtiest drive (steam), its smoke is nearly black
const DIRTIEST_DRIVE = 3;
// where the exhaust comes out of the first unit, as share of its length from the middle (front is -)
const EXHAUST_AT = {steam: -0.3, diesel: 0, bus: 0.42, plane: 0.45};
// the light of the head lights on the ground: how long it reaches, how wide it is at the vehicle and at
// the end, in how many pieces it follows the hills, and how high above the ground (the road is 0.04)
const BEAM_LENGTH = 1.4;
const BEAM_NEAR = 0.1;
const BEAM_FAR = 0.5;
const BEAM_STEPS = 4;
const BEAM_LIFT = 0.07;

const beamVertexShader = /* glsl */ `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const beamFragmentShader = /* glsl */ `
    uniform float uNight;
    uniform vec3 uColor;
    varying vec2 vUv;

    void main() {
        float side = 1.0 - abs(vUv.x - 0.5) * 2.0;
        // in rings like the street lamps, brightest at the car
        float light = floor((1.0 - vUv.y) * min(side * 2.0, 1.0) * 4.0) / 4.0;
        if (light <= 0.0) discard;
        gl_FragColor = vec4(uColor * light * uNight, 1.0);
    }
`;

/**
 * Strip on the ground in front of a vehicle, a pair of points (left, right) per step. The points are set
 * every frame, see placeBeam.
 */
function beamGeometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array((BEAM_STEPS + 1) * 6), 3));
    const uv = [];
    const index = [];
    for (let k = 0; k <= BEAM_STEPS; k++) {
        uv.push(0, k / BEAM_STEPS, 1, k / BEAM_STEPS);
        if (k > 0) {
            const a = (k - 1) * 2;
            index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
    }
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
}

/**
 * Draws the lines as colored paths and the vehicles. In normal play the vehicles drive by their
 * timetables (see Fleet), during a test the vehicles of the simulation are shown.
 */
export class LineView {
    group = new THREE.Group();
    meshes = new Map();
    exhausts = new Map();
    fleet = null;
    shown = [];
    night = 0;
    // the routes of the lines as colored paths on the map, the player can hide them
    routesVisible = true;

    /**
     * @param {import("./terrain.js").Terrain} terrain
     * @param {import("./particles.js").Particles} particles - For the exhaust.
     */
    constructor(terrain, particles) {
        this.terrain = terrain;
        this.particles = particles;
        this.beamMaterial = new THREE.ShaderMaterial({
            vertexShader: beamVertexShader,
            fragmentShader: beamFragmentShader,
            uniforms: {uNight: {value: 0}, uColor: {value: new THREE.Color(0.45, 0.42, 0.3)}},
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.blinkMaterial = new THREE.MeshBasicMaterial({color: themeColor("--color-lose")});
    }

    /**
     * @param {Object} city - Objects, lines and vehicles.
     * @param {string|null} logo - Company logo for the vehicles.
     */
    update(city, logo) {
        for (const units of this.meshes.values()) units[0].userData.beam?.geometry.dispose();
        this.group.clear();
        this.meshes.clear();
        this.exhausts.clear();
        const lines = [];
        // electric vehicles without power stay in the depot
        const standing = new PowerGrid(city.objects).standing(city.objects, city.lines, city.vehicles);
        // and the ones without a driver
        if (city.staff != null) {
            const capacity = (v) => vehicleCapacity(v.design, v.cars);
            for (const vehicle of staffing(city.staff, city.objects, city.vehicles, capacity).standing)
                standing.add(vehicle);
        }
        for (const line of city.lines) {
            const {route} = planLine(city.objects, line.type, line.stops);
            // can happen when a road on the way was demolished
            if (route == null) continue;
            this.group.add(this.createPath(line, route));
            const vehicles = city.vehicles.filter((v) => v.line_id === line.id && !standing.has(v));
            for (const vehicle of vehicles) {
                const units = buildVehicle(vehicle, logo);
                units.forEach((unit) => this.group.add(unit));
                this.meshes.set(vehicle.id, units);
                const drive = designDrive(vehicle.design);
                const emissions = DRIVES[line.type][drive].emissions;
                if (emissions > 0) {
                    const box = new THREE.Box3().setFromObject(units[0]);
                    const at = EXHAUST_AT[drive] ?? EXHAUST_AT[line.type] ?? 0;
                    this.exhausts.set(vehicle.id, {
                        ...smokeLook(emissions / DIRTIEST_DRIVE),
                        type: line.type,
                        offset: new THREE.Vector3(0, box.max.y, at * units[0].userData.length),
                    });
                }
                this.addLights(line.type, units[0]);
            }
            lines.push({...line, route, vehicles});
        }
        this.fleet = new Fleet({lines, startMinute: gameMinute(Date.now())});
        this.render(this.fleet.vehicles);
    }

    /**
     * Head lights that light the street in front of buses and trains at night, a blinking light on planes.
     */
    addLights(type, unit) {
        if (type === "plane") {
            const blink = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), this.blinkMaterial);
            blink.position.set(0, new THREE.Box3().setFromObject(unit).max.y + 0.03, unit.userData.length * 0.3);
            unit.add(blink);
            return;
        }
        // not part of the vehicle, it lies on the ground ahead and doesn't tilt with it
        const beam = new THREE.Mesh(beamGeometry(), this.beamMaterial);
        beam.frustumCulled = false;
        unit.userData.beam = beam;
        this.group.add(beam);
    }

    /**
     * Puts the light on the ground in front of the vehicle, every point at the height of the ground there,
     * so it doesn't go into a hill or hang in the air.
     *
     * @param {THREE.Mesh} beam
     * @param {{x: number, y: number, angle: number}} front - Front of the vehicle on its route.
     */
    placeBeam(beam, front) {
        const position = beam.geometry.attributes.position;
        const forward = {x: Math.cos(front.angle), y: Math.sin(front.angle)};
        const left = {x: forward.y, y: -forward.x};
        for (let k = 0; k <= BEAM_STEPS; k++) {
            const t = k / BEAM_STEPS;
            const half = BEAM_NEAR + (BEAM_FAR - BEAM_NEAR) * t;
            const cx = front.x + forward.x * t * BEAM_LENGTH;
            const cy = front.y + forward.y * t * BEAM_LENGTH;
            for (const [i, side] of [
                [k * 2, 1],
                [k * 2 + 1, -1],
            ]) {
                const x = cx + left.x * half * side;
                const y = cy + left.y * half * side;
                position.setXYZ(i, x, this.terrain.heightAt(x, y) + BEAM_LIFT, y);
            }
        }
        position.needsUpdate = true;
    }

    /**
     * @param {number} night - 0 by day, 1 in the middle of the night.
     * @param {number} time - Seconds, for the blinking.
     */
    setNight(night, time) {
        this.night = night;
        this.beamMaterial.uniforms.uNight.value = night;
        this.beamMaterial.visible = night > 0.05;
        this.blinkMaterial.visible = night > 0.3 && time % 1.2 < 0.15;
    }

    /**
     * Smoke of the dirty vehicles that are driving, darker the dirtier the drive is.
     *
     * @param {number} dt
     */
    smoke(dt) {
        for (const vehicle of this.shown) {
            const exhaust = this.exhausts.get(vehicle.id);
            const unit = this.meshes.get(vehicle.id)?.[0];
            if (exhaust == null || unit == null || !vehicle.running) continue;
            exhaust.carry = (exhaust.carry ?? Math.random()) + exhaust.rate * dt;
            for (; exhaust.carry >= 1; exhaust.carry--) {
                const at = exhaust.offset
                    .clone()
                    .applyAxisAngle(new THREE.Vector3(0, 1, 0), unit.rotation.y)
                    .add(unit.position);
                const big = exhaust.type === "train";
                this.particles.emit(at, {
                    color: exhaust.color,
                    alpha: exhaust.alpha,
                    life: exhaust.type === "plane" ? 1.6 : big ? 2.2 : 1.3,
                    size: big ? 0.14 : 0.07,
                    grow: big ? 0.55 : 0.22,
                    vy: exhaust.type === "plane" ? 0 : 0.35,
                    windy: exhaust.type === "plane" ? 0.2 : 0.6,
                });
            }
        }
    }

    heightAt(type, x, y) {
        return this.terrain.heightAt(x, y) + (type === "plane" ? PLANE_HEIGHT : 0.06);
    }

    createPath(line, route) {
        const points = [];
        for (const path of route.segments) {
            for (const p of path) {
                points.push(new THREE.Vector3(p.x, this.heightAt(line.type, p.x, p.y) + 0.05, p.y));
            }
        }
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const material = new THREE.LineBasicMaterial({color: themeColor(LINE_COLORS[line.type])});
        const path = new THREE.Line(geometry, material);
        path.userData.route = true;
        path.visible = this.routesVisible;
        return path;
    }

    /**
     * Shows or hides the routes of all lines on the map.
     */
    showRoutes(visible) {
        this.routesVisible = visible;
        for (const child of this.group.children) {
            if (child.userData.route) child.visible = visible;
        }
    }

    /**
     * Places the units of the vehicles at their route positions. Train cars follow the first one.
     *
     * @param {Object[]} vehicles - Vehicle states of a Fleet (normal play or simulation).
     */
    render(vehicles) {
        this.shown = vehicles;
        for (const vehicle of vehicles) {
            const units = this.meshes.get(vehicle.id);
            if (units == null) continue;
            let offset = 0;
            for (const unit of units) {
                // waiting vehicles stand in the depot
                unit.visible = vehicle.running;
                if (!vehicle.running) continue;
                const length = unit.userData.length;
                const middle = vehicle.distance - offset - length / 2;
                const point = routePoint(vehicle.line.route, middle);
                unit.position.set(point.x, this.heightAt(vehicle.type, point.x, point.y), point.y);
                // the models look along -z (north), on a slope the front goes up or down with the ground
                let pitch = 0;
                if (vehicle.type !== "plane") {
                    const front = routePoint(vehicle.line.route, middle + length / 2);
                    const back = routePoint(vehicle.line.route, middle - length / 2);
                    const rise = this.terrain.heightAt(front.x, front.y) - this.terrain.heightAt(back.x, back.y);
                    pitch = Math.atan2(rise, length);
                }
                unit.rotation.set(pitch, -point.angle - Math.PI / 2, 0, "YXZ");
                offset += length;
            }
            const beam = units[0].userData.beam;
            if (beam != null) {
                beam.visible = vehicle.running && this.night > 0.05;
                if (beam.visible) this.placeBeam(beam, routePoint(vehicle.line.route, vehicle.distance));
            }
        }
    }

    /**
     * Moves the vehicles in normal play.
     *
     * @param {number} dt
     * @param {((vehicle: Object, stopId: number) => void)|null} onStop - A vehicle is at a stop.
     */
    animate(dt, onStop = null) {
        if (this.fleet == null) return;
        this.fleet.step(dt, onStop == null ? null : (vehicle, stop) => onStop(vehicle, vehicle.line.stops[stop]));
        this.render(this.fleet.vehicles);
    }
}
