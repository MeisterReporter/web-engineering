import * as THREE from "three";
import {GROUP_SIZES, PASSENGERS, SIM_TICK} from "@shared/balancing.js";
import {inputCost, Simulation, TEST_TICKS} from "@shared/simulation.js";
import {formatNumber, t} from "../i18n.js";
import {themeColor} from "./theme.js";

const MAX_PASSENGERS = 1200;
const dummy = new THREE.Object3D();

/**
 * Runs a stability test in the browser: placing passenger groups, stepping the simulation in real time
 * and rendering passengers and vehicles. The server gets seed + inputs afterwards and checks the result.
 */
export class TestMode {
    simulation = null;
    inputs = [];
    running = false;
    speed = 1;
    accumulator = 0;
    passengerType = "commuter";
    groupSize = GROUP_SIZES[1];

    /**
     * @param {Object} options
     * @param {HTMLElement} options.panel
     * @param {import("./scene.js").GameScene} options.scene
     * @param {(name: string) => THREE.Object3D} options.model
     * @param {(result: Object) => void} options.onFinish - Called with the inputs when the simulation is done.
     * @param {(message: string, type?: string) => void} options.toast
     */
    constructor({panel, scene, model, onFinish, toast}) {
        this.panel = panel;
        this.scene = scene;
        this.onFinish = onFinish;
        this.toast = toast;

        const source = model("passenger");
        let mesh = null;
        source.traverse((child) => {
            if (child.isMesh && mesh == null) mesh = child;
        });
        this.instances = new THREE.InstancedMesh(mesh.geometry, mesh.material, MAX_PASSENGERS);
        this.instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.instances.count = 0;
        this.instances.frustumCulled = false;
        this.markers = new THREE.Group();
        this.colors = {};
        for (const type of Object.keys(PASSENGERS)) {
            this.colors[type] = themeColor(`--color-${type}`);
        }
        this.createControls();
    }

    createControls() {
        const types = this.panel.querySelector(".passenger-types");
        for (const type of Object.keys(PASSENGERS)) {
            const button = document.createElement("button");
            button.classList.add("icon-button", "passenger-type");
            button.setAttribute("passenger", type);
            button.title = t(`passengers.${type}.description`);
            const icon = document.createElement("img");
            icon.src = `/img/icons/${type}.png`;
            icon.alt = "";
            const label = document.createElement("div");
            label.textContent = `${t(`passengers.${type}.name`)} (${formatNumber(PASSENGERS[type].cost, 1)})`;
            button.append(icon, label);
            button.addEventListener("click", () => {
                this.passengerType = type;
                this.updatePanel();
            });
            types.appendChild(button);
        }
        const sizes = this.panel.querySelector(".group-sizes");
        for (const size of GROUP_SIZES) {
            const button = document.createElement("button");
            button.classList.add("outlined", "group-size");
            button.textContent = `${size}`;
            button.addEventListener("click", () => {
                this.groupSize = size;
                this.updatePanel();
            });
            sizes.appendChild(button);
        }
        this.panel.querySelector(".start").addEventListener("click", () => this.run());
        this.panel.querySelector(".speed").addEventListener("click", () => {
            this.speed = this.speed === 1 ? 4 : 1;
            this.updatePanel();
        });
    }

    /**
     * @param {Object} test - Answer of the backend: id, seed, budget, city snapshot.
     * @param {import("./terrain.js").Terrain} terrain
     * @param {import("./lineview.js").LineView} lineView
     */
    start(test, terrain, lineView) {
        this.test = test;
        this.terrain = terrain;
        this.lineView = lineView;
        this.inputs = [];
        this.running = false;
        this.speed = 1;
        this.simulation = new Simulation({city: test.city, seed: test.seed});
        this.markers.clear();
        this.scene.scene.add(this.instances, this.markers);
        this.panel.classList.remove("hidden");
        this.updatePanel();
        this.render();
    }

    stop() {
        this.simulation = null;
        this.running = false;
        this.scene.scene.remove(this.instances, this.markers);
        this.panel.classList.add("hidden");
    }

    get active() {
        return this.simulation != null;
    }

    budgetLeft() {
        return this.test.budget - inputCost(this.inputs);
    }

    /**
     * Places a group on the clicked cell. Before the start the groups appear at tick 0.
     */
    place(cell) {
        if (this.simulation == null || this.simulation.done || cell == null) return;
        if (this.terrain.isWater(cell.x, cell.y)) {
            this.toast(t("test.noWater"), "error");
            return;
        }
        const group = {
            tick: this.simulation.tick,
            type: this.passengerType,
            x: cell.x,
            y: cell.y,
            count: this.groupSize,
        };
        if (inputCost([group]) > this.budgetLeft()) {
            this.toast(t("test.noBudget"), "error");
            return;
        }
        this.inputs.push(group);
        this.simulation.addGroup(group);

        const marker = new THREE.Mesh(
            new THREE.ConeGeometry(0.3, 0.8, 4),
            new THREE.MeshLambertMaterial({color: this.colors[group.type]}),
        );
        marker.rotation.x = Math.PI;
        marker.position.set(cell.x + 0.5, this.terrain.heightAt(cell.x + 0.5, cell.y + 0.5) + 1, cell.y + 0.5);
        this.markers.add(marker);
        this.updatePanel();
    }

    run() {
        if (this.running) return;
        this.running = true;
        this.updatePanel();
    }

    update(dt) {
        if (this.simulation == null) return;
        if (this.running && !this.simulation.done) {
            this.accumulator += dt * this.speed;
            while (this.accumulator >= SIM_TICK && !this.simulation.done) {
                this.accumulator -= SIM_TICK;
                this.simulation.step();
            }
            this.updatePanel();
            if (this.simulation.done) {
                this.running = false;
                this.onFinish(this.inputs, this.simulation.result);
            }
        }
        this.render();
    }

    render() {
        const simulation = this.simulation;
        let count = 0;
        for (const passenger of simulation.passengers) {
            if (passenger.state === "ride" || passenger.state === "visit" || passenger.state === "done") continue;
            if (count >= MAX_PASSENGERS) break;
            // spread them a bit, otherwise a whole group stands on one point
            const jx = ((passenger.id * 37) % 11) / 22 - 0.25;
            const jy = ((passenger.id * 53) % 13) / 26 - 0.25;
            const x = passenger.x + jx;
            const y = passenger.y + jy;
            dummy.position.set(x, this.terrain.heightAt(x, y), y);
            dummy.scale.setScalar(1.6);
            dummy.updateMatrix();
            this.instances.setMatrixAt(count, dummy.matrix);
            this.instances.setColorAt(count, this.colors[passenger.type]);
            count++;
        }
        this.instances.count = count;
        this.instances.instanceMatrix.needsUpdate = true;
        if (this.instances.instanceColor) this.instances.instanceColor.needsUpdate = true;

        for (const vehicle of this.lineView.vehicles) vehicle.mesh.visible = false;
        simulation.vehicles.forEach((vehicle, index) => {
            const mesh = this.lineView.vehicles[index]?.mesh;
            if (mesh == null) return;
            mesh.visible = true;
            this.lineView.place(mesh, vehicle.type, vehicle);
        });
    }

    updatePanel() {
        const simulation = this.simulation;
        this.panel.querySelectorAll(".passenger-type").forEach((button) => {
            button.classList.toggle("active", button.getAttribute("passenger") === this.passengerType);
        });
        this.panel.querySelectorAll(".group-size").forEach((button) => {
            button.classList.toggle("active", Number(button.textContent) === this.groupSize);
        });
        this.panel.querySelector(".budget").textContent = t("test.budget", {
            left: formatNumber(this.budgetLeft(), 1),
            total: formatNumber(this.test.budget),
        });
        const left = Math.max(Math.ceil((TEST_TICKS - simulation.tick) * SIM_TICK), 0);
        this.panel.querySelector(".time").textContent = t("test.time", {seconds: left});
        this.panel.querySelector(".start").classList.toggle("hidden", this.running || simulation.done);
        this.panel.querySelector(".speed").textContent = `x${this.speed}`;
        this.panel.querySelector(".hint").textContent = this.running ? t("test.hintRunning") : t("test.hintPlace");
    }

    get health() {
        return this.simulation?.totalHealth ?? 1;
    }
}
