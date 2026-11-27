import * as THREE from "three";
import {VEHICLES} from "@shared/balancing.js";
import {planLine, routePoint} from "@shared/lines.js";
import {themeColor} from "./theme.js";

const LINE_COLORS = {bus: "--color-bus", train: "--color-train", plane: "--color-plane"};
// Planes fly a bit above the city
const PLANE_HEIGHT = 4;

/**
 * Draws the lines as colored paths and lets the vehicles drive along them.
 */
export class LineView {
    group = new THREE.Group();
    vehicles = [];
    routes = new Map();

    /**
     * @param {import("./terrain.js").Terrain} terrain
     * @param {(name: string) => THREE.Object3D} model
     */
    constructor(terrain, model) {
        this.terrain = terrain;
        this.model = model;
    }

    update(city) {
        this.group.clear();
        this.vehicles = [];
        this.routes.clear();
        for (const line of city.lines) {
            const {route} = planLine(city.objects, line.type, line.stops);
            // can happen when a road on the way was demolished
            if (route == null) continue;
            this.routes.set(line.id, route);
            this.group.add(this.createPath(line, route));

            const total = route.lengths.reduce((a, b) => a + b, 0);
            const lineVehicles = city.vehicles.filter((v) => v.line_id === line.id);
            lineVehicles.forEach((vehicle, index) => {
                const mesh = this.model(vehicle.type);
                this.group.add(mesh);
                this.vehicles.push({mesh, route, type: vehicle.type, offset: (index / lineVehicles.length) * total});
            });
        }
    }

    heightAt(type, x, y) {
        return this.terrain.heightAt(x, y) + (type === "plane" ? PLANE_HEIGHT : 0.12);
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
     * Places a vehicle mesh at a route position.
     */
    place(mesh, type, point) {
        mesh.position.set(point.x, this.heightAt(type, point.x, point.y), point.y);
        // the models look along -z (north)
        mesh.rotation.y = -point.angle - Math.PI / 2;
    }

    /**
     * Moves the vehicles in normal play, without passengers. During a test the simulation positions are used.
     */
    animate(time) {
        for (const vehicle of this.vehicles) {
            const point = routePoint(vehicle.route, vehicle.offset + time * VEHICLES[vehicle.type].speed);
            this.place(vehicle.mesh, vehicle.type, point);
        }
    }
}
