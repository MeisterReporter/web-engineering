import * as THREE from "three";
import {Fleet} from "@shared/fleet.js";
import {planLine, routePoint} from "@shared/lines.js";
import {gameMinute} from "@shared/timetable.js";
import {themeColor} from "./theme.js";
import {buildVehicle} from "./vehiclemodel.js";

const LINE_COLORS = {bus: "--color-bus", train: "--color-train", plane: "--color-plane"};
// Planes fly a bit above the city
const PLANE_HEIGHT = 4;

/**
 * Draws the lines as colored paths and the vehicles. In normal play the vehicles drive by their
 * timetables (see Fleet), during a test the vehicles of the simulation are shown.
 */
export class LineView {
    group = new THREE.Group();
    meshes = new Map();
    fleet = null;

    /**
     * @param {import("./terrain.js").Terrain} terrain
     */
    constructor(terrain) {
        this.terrain = terrain;
    }

    /**
     * @param {Object} city - Objects, lines and vehicles.
     * @param {string|null} logo - Company logo for the vehicles.
     */
    update(city, logo) {
        this.group.clear();
        this.meshes.clear();
        const lines = [];
        for (const line of city.lines) {
            const {route} = planLine(city.objects, line.type, line.stops);
            // can happen when a road on the way was demolished
            if (route == null) continue;
            this.group.add(this.createPath(line, route));
            const vehicles = city.vehicles.filter((v) => v.line_id === line.id);
            for (const vehicle of vehicles) {
                const units = buildVehicle(vehicle, logo);
                units.forEach((unit) => this.group.add(unit));
                this.meshes.set(vehicle.id, units);
            }
            lines.push({...line, route, vehicles});
        }
        this.fleet = new Fleet({lines, startMinute: gameMinute(Date.now())});
        this.render(this.fleet.vehicles);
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
        return new THREE.Line(geometry, material);
    }

    /**
     * Places the units of the vehicles at their route positions. Train cars follow the first one.
     *
     * @param {Object[]} vehicles - Vehicle states of a Fleet (normal play or simulation).
     */
    render(vehicles) {
        for (const vehicle of vehicles) {
            const units = this.meshes.get(vehicle.id);
            if (units == null) continue;
            let offset = 0;
            for (const unit of units) {
                // waiting vehicles stand in the depot
                unit.visible = vehicle.running;
                if (!vehicle.running) continue;
                const point = routePoint(vehicle.line.route, vehicle.distance - offset - unit.userData.length / 2);
                unit.position.set(point.x, this.heightAt(vehicle.type, point.x, point.y), point.y);
                // the models look along -z (north)
                unit.rotation.y = -point.angle - Math.PI / 2;
                offset += unit.userData.length;
            }
        }
    }

    /**
     * Moves the vehicles in normal play.
     */
    animate(dt) {
        if (this.fleet == null) return;
        this.fleet.step(dt, null);
        this.render(this.fleet.vehicles);
    }
}
