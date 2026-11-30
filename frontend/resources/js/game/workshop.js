import * as THREE from "three";
import {TransformControls} from "three/addons/controls/TransformControls.js";
import {DRIVES, OWN_DESIGN, VEHICLES} from "@shared/balancing.js";
import {driveAvailable, gameYear} from "@shared/era.js";
import {
    buildRequirements,
    buildStats,
    PART_CATEGORIES,
    partBox,
    partModel,
    PARTS,
    SNAP,
    starterParts,
} from "@shared/parts.js";
import {labBonus, labDesign, labOptions, labProblem, researchState, unitCost, unlockingTech} from "@shared/research.js";
import {api} from "../api.js";
import {formatNumber, t} from "../i18n.js";
import {holdToConfirm} from "../components/holdbutton.js";
import {model} from "./models.js";
import {efficiencyItem} from "./tendereditor.js";
import {themeColor} from "./theme.js";
import {tint} from "./vehiclemodel.js";

const MIN_PITCH = 0.08;
const MAX_PITCH = 1.4;
const DRAG_THRESHOLD = 5;
const PRODUCTION_STEPS = [0, 9, 49];
// the highest a part may stand, like in shared/parts.js
const TOP = 1.2;

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

const snap = (value) => Math.round(value / SNAP) * SNAP;

/**
 * The building area: the parts of the vehicle on a grid floor. A click selects a part, the gizmo moves it
 * on the grid. Dragging somewhere else turns the view, the wheel zooms.
 */
class BuilderView {
    yaw = -0.8;
    pitch = 0.45;
    zoom = 1;
    selected = null;
    hovered = null;
    groups = [];

    /**
     * @param {HTMLCanvasElement} canvas
     * @param {Object} handlers
     * @param {(index: number|null) => void} handlers.onSelect
     * @param {(index: number, position: {x: number, y: number, z: number}) => void} handlers.onMove
     */
    constructor(canvas, {onSelect, onMove}) {
        this.canvas = canvas;
        this.onSelect = onSelect;
        this.renderer = new THREE.WebGLRenderer({canvas, antialias: true});
        this.scene = new THREE.Scene();
        this.scene.background = themeColor("--color-bg");
        this.camera = new THREE.PerspectiveCamera(35, 1, 0.02, 40);
        this.scene.add(new THREE.GridHelper(4, 80, themeColor("--color-line-hi"), themeColor("--color-line")));
        const sun = new THREE.DirectionalLight(0xffffff, 2);
        sun.position.set(2, 4, 3);
        this.scene.add(sun, new THREE.HemisphereLight(0xffffff, themeColor("--color-line"), 1.3));
        this.vehicle = new THREE.Group();
        this.frames = new THREE.Group();
        this.scene.add(this.vehicle, this.frames);
        this.raycaster = new THREE.Raycaster();
        this.colors = {selected: themeColor("--color-bus"), hovered: themeColor("--color-ink")};
        this.target = new THREE.Vector3(0, 0.15, 0);
        this.radius = 0.6;

        this.transform = new TransformControls(this.camera, canvas);
        this.transform.setTranslationSnap(SNAP);
        this.transform.setSize(0.7);
        this.scene.add(this.transform.getHelper());
        this.transform.addEventListener("change", () => this.render());
        this.transform.addEventListener("objectChange", () => {
            const group = this.transform.object;
            // nothing goes below the floor
            group.position.y = Math.max(group.position.y, 0);
            this.paint();
            onMove(group.userData.index, {
                x: snap(group.position.x),
                y: snap(-group.position.z),
                z: snap(group.position.y),
            });
        });

        let start = null;
        canvas.addEventListener("pointerdown", (e) => {
            // the gizmo takes the pointer when it is over one of its handles
            if (this.transform.axis != null) return;
            start = {x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, dragged: false};
        });
        canvas.addEventListener("pointermove", (e) => {
            if (start == null) {
                if (!this.transform.dragging) this.hover(this.partAt(e));
                return;
            }
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            if (Math.hypot(dx, dy) > DRAG_THRESHOLD) start.dragged = true;
            if (!start.dragged) return;
            this.yaw = start.yaw - dx * 0.01;
            this.pitch = THREE.MathUtils.clamp(start.pitch + dy * 0.01, MIN_PITCH, MAX_PITCH);
            this.render();
        });
        canvas.addEventListener("pointerup", (e) => {
            if (start != null && !start.dragged) {
                const index = this.partAt(e);
                this.select(index);
                this.onSelect(index);
            }
            start = null;
        });
        canvas.addEventListener("wheel", (e) => {
            e.preventDefault();
            this.zoom = THREE.MathUtils.clamp(this.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.3, 4);
            this.render();
        });
        new ResizeObserver(() => this.render()).observe(canvas);
    }

    /**
     * Shows the parts. With `frame` the view is turned to the whole vehicle.
     */
    show(parts, frame = false) {
        this.transform.detach();
        this.vehicle.clear();
        this.groups = parts.map((placed, index) => {
            const group = new THREE.Group();
            group.position.set(placed.x, placed.z, -placed.y);
            group.rotation.y = (placed.rot * Math.PI) / 2;
            group.userData.index = index;
            const mesh = model(partModel(placed.part));
            if (PARTS[placed.part].mirror) mesh.scale.x = -1;
            tint(mesh, OWN_DESIGN.colors);
            mesh.traverse((child) => {
                if (child.isMesh) child.userData.index = index;
            });
            group.add(mesh);
            this.vehicle.add(group);
            return group;
        });
        if (frame && parts.length > 0) {
            const box = new THREE.Box3().setFromObject(this.vehicle);
            this.target = box.getCenter(new THREE.Vector3());
            this.radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.3);
        }
        if (this.selected != null && this.groups[this.selected] == null) this.selected = null;
        this.select(this.selected);
    }

    partAt(event) {
        const rect = this.canvas.getBoundingClientRect();
        const pointer = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(pointer, this.camera);
        const hit = this.raycaster.intersectObjects(this.vehicle.children, true)[0];
        return hit?.object.userData.index ?? null;
    }

    /**
     * Frames around the selected and the hovered part.
     */
    paint() {
        for (const frame of this.frames.children) frame.geometry.dispose();
        this.frames.clear();
        this.vehicle.updateMatrixWorld(true);
        for (const [index, color] of [
            [this.hovered, this.colors.hovered],
            [this.selected, this.colors.selected],
        ]) {
            const group = this.groups[index];
            if (group == null) continue;
            group.traverse((child) => {
                if (!child.isMesh) return;
                const edges = new THREE.LineSegments(
                    new THREE.EdgesGeometry(child.geometry, 30),
                    new THREE.LineBasicMaterial({color, depthTest: false}),
                );
                edges.applyMatrix4(child.matrixWorld);
                this.frames.add(edges);
            });
        }
    }

    select(index) {
        this.selected = index;
        if (index == null || this.groups[index] == null) this.transform.detach();
        else this.transform.attach(this.groups[index]);
        this.paint();
        this.render();
    }

    hover(index) {
        if (index === this.hovered) return;
        this.hovered = index;
        this.canvas.style.cursor = index == null ? "grab" : "pointer";
        this.paint();
        this.render();
    }

    render() {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        if (width === 0 || height === 0) return;
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        const half = THREE.MathUtils.degToRad(this.camera.fov / 2);
        const fit = Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect));
        const distance = (this.radius / Math.sin(fit)) * this.zoom;
        const horizontal = Math.cos(this.pitch) * distance;
        this.camera.position.set(
            this.target.x + Math.sin(this.yaw) * horizontal,
            this.target.y + Math.sin(this.pitch) * distance,
            this.target.z + Math.cos(this.yaw) * horizontal,
        );
        this.camera.lookAt(this.target);
        this.renderer.render(this.scene, this.camera);
    }
}

/**
 * The design office of the lab, a vehicle builder: parts from the list on the left are put together in the
 * middle, the gizmo moves them on the grid. On the right are the values, what the vehicle still needs to
 * drive and what building it costs. Drafts are saved, a release starts the production.
 */
export class Workshop {
    selected = null;

    /**
     * @param {HTMLElement} element
     * @param {Object} options
     * @param {() => Object} options.getCity
     * @param {(method: string, url: string, body?: Object) => Promise} options.onAction
     */
    constructor(element, {getCity, onAction}) {
        this.element = element;
        this.getCity = getCity;
        this.onAction = onAction;
        this.view = new BuilderView(element.querySelector(".workshop-view"), {
            onSelect: (index) => {
                this.selected = index;
                this.renderInfo();
            },
            onMove: (index, position) => {
                Object.assign(this.draft.parts[index], position);
                this.renderInfo();
            },
        });
        this.name = element.querySelector(".workshop-name");
        this.name.addEventListener("input", () => (this.draft.name = this.name.value));
        element.querySelector(".close").addEventListener("click", () => this.close());
        element.querySelector(".save").addEventListener("click", () => this.save());
        holdToConfirm(element.querySelector(".release"), () => this.release());
        for (const side of element.querySelectorAll(".workshop-side")) {
            side.querySelector(".side-toggle").addEventListener("click", () => {
                side.classList.toggle("side-toggled");
                this.view.render();
            });
        }
        // the same as the keys, for phones and everybody who doesn't know them
        this.tools = element.querySelector(".part-tools");
        const actions = {turn: () => this.turn(), copy: () => this.duplicate(), remove: () => this.remove()};
        for (const button of this.tools.querySelectorAll("button")) {
            button.addEventListener("click", actions[button.dataset.action]);
        }
        addEventListener("keydown", (e) => this.key(e));
    }

    get isOpen() {
        return !this.element.classList.contains("hidden");
    }

    /**
     * R turns the selected part, Delete removes it, Ctrl+D copies it, Escape lets go of it.
     */
    key(event) {
        if (!this.isOpen || event.target instanceof HTMLInputElement) return;
        if (event.key === "Escape") {
            if (this.selected != null) this.select(null);
            else this.close();
            return;
        }
        if (this.selected == null) return;
        if (event.key === "Delete" || event.key === "Backspace") {
            event.preventDefault();
            this.remove();
        } else if (event.key.toLowerCase() === "r") {
            this.turn();
        } else if (event.key.toLowerCase() === "d" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            this.duplicate();
        }
    }

    research() {
        const city = this.getCity();
        return {state: researchState(city.lab?.research ?? [], Date.now()), year: gameYear(city.founded, Date.now())};
    }

    /**
     * Opens a draft, or a new one of a type that starts with a vehicle that drives.
     *
     * @param {Object|null} design - A draft from the lab.
     * @param {string} type
     */
    async open(design, type) {
        // the research decides what can be used, it is loaded with the company window otherwise
        const city = this.getCity();
        if (city.lab == null) city.lab = await api("GET", "/city/lab");
        this.draft = {
            id: design?.id ?? null,
            name: design?.name ?? t("lab.newName", {type: t(`vehicles.${type}`)}),
            type,
            parts: structuredClone(design?.parts ?? starterParts(type)),
        };
        this.selected = null;
        this.name.value = this.draft.name;
        this.element.classList.remove("hidden");
        this.view.selected = null;
        this.view.show(this.draft.parts, true);
        this.renderParts();
        this.renderInfo();
    }

    close() {
        this.view.select(null);
        this.element.classList.add("hidden");
    }

    select(index) {
        this.selected = index;
        this.view.select(index);
        this.renderInfo();
    }

    update() {
        this.view.selected = this.selected;
        this.view.show(this.draft.parts);
        this.renderInfo();
    }

    /**
     * A new part goes behind the selected one, or on top of the vehicle, from where it is moved.
     */
    addPart(key) {
        const [, length, height] = PARTS[key].size;
        const near = this.draft.parts[this.selected];
        let position = {x: 0, y: 0, z: 0};
        if (near != null) {
            position = {x: near.x, y: snap(partBox(near).min.y - length / 2), z: near.z};
        } else if (this.draft.parts.length > 0) {
            const top = Math.max(...this.draft.parts.map((p) => partBox(p).max.z));
            position.z = snap(top + SNAP);
        }
        position.z = Math.min(position.z, TOP - height);
        this.draft.parts.push({part: key, ...position, rot: 0});
        this.selected = this.draft.parts.length - 1;
        this.update();
    }

    turn() {
        const placed = this.draft.parts[this.selected];
        placed.rot = (placed.rot + 1) % 4;
        this.update();
    }

    remove() {
        this.draft.parts.splice(this.selected, 1);
        this.selected = null;
        this.update();
    }

    duplicate() {
        const original = this.draft.parts[this.selected];
        const box = partBox(original);
        this.draft.parts.push({...original, y: snap(original.y - (box.max.y - box.min.y))});
        this.selected = this.draft.parts.length - 1;
        this.update();
    }

    partFacts(part) {
        const facts = [t("lab.weight", {value: formatNumber(part.weight, 1)})];
        if (part.power) facts.push(t("lab.power", {value: formatNumber(part.power)}));
        if (part.seats) facts.push(t("lab.seats", {count: part.seats}));
        if (part.standing) facts.push(t("lab.standing", {count: part.standing}));
        return facts.join(" · ");
    }

    /**
     * The parts of the type by category, the ones that are not researched yet can't be used.
     */
    renderParts() {
        const box = this.element.querySelector(".workshop-parts .side-content");
        box.replaceChildren(el("h3", ["font-bold"], t("lab.parts")), el("p", ["text-mute", "hint"], t("lab.keys")));
        const {state} = this.research();
        const options = labOptions(this.draft.type, state.done);
        for (const category of PART_CATEGORIES) {
            const keys = Object.keys(PARTS).filter(
                (key) => PARTS[key].type === this.draft.type && PARTS[key].category === category,
            );
            if (keys.length === 0) continue;
            const details = el("details", ["part-category"]);
            details.open = true;
            details.appendChild(el("summary", ["font-bold"], t(`lab.category.${category}`)));
            const list = el("div", ["part-list"]);
            for (const key of keys) {
                const button = el("button", ["outlined", "small", "part-button"]);
                button.type = "button";
                // no span inside, it would get the face of the big pixel buttons
                button.append(el("b", [], t(`parts.${key}`)), el("small", ["text-mute"], this.partFacts(PARTS[key])));
                if (!options.parts.has(key)) {
                    const tech = unlockingTech(this.draft.type, key);
                    button.disabled = true;
                    button.title = tech == null ? "" : t("lab.needs", {name: t(`research.${tech}.name`)});
                }
                button.addEventListener("click", () => this.addPart(key));
                list.appendChild(button);
            }
            details.appendChild(list);
            box.appendChild(details);
        }
    }

    /**
     * The selected part, what the vehicle still needs, its values and the costs, in sections that can be
     * closed.
     */
    renderInfo() {
        const box = this.element.querySelector(".workshop-info .side-content");
        box.replaceChildren();
        const {state, year} = this.research();
        const {type, parts} = this.draft;
        const section = (title, children) => {
            const details = el("details", ["info-section"]);
            details.open = true;
            details.append(el("summary", ["font-bold"], title), ...children);
            return details;
        };
        const placed = parts[this.selected];
        this.tools.classList.toggle("hidden", placed == null);
        if (placed != null) {
            box.appendChild(
                el("div", ["part-focus"], `${t(`parts.${placed.part}`)} · ${this.partFacts(PARTS[placed.part])}`),
            );
        }

        const checklist = el("ul", ["checklist"]);
        for (const requirement of buildRequirements(type, parts)) {
            const text = t(`lab.req.${requirement.key}`, {have: requirement.have, need: requirement.need});
            checklist.appendChild(
                el("li", [requirement.ok ? "text-win" : "text-lose"], `${requirement.ok ? "✓" : "✗"} ${text}`),
            );
        }
        box.appendChild(section(t("lab.needed"), [checklist]));

        const stats = buildStats(type, parts, labBonus(state.done), year);
        const values = el("ul", ["stats"]);
        values.append(
            el("li", [], stats.drive == null ? t("lab.noDrive") : t(`drives.${type}.${stats.drive}`)),
            el("li", [], t("lab.places", {seats: stats.seats, standing: stats.standing})),
            el(
                "li",
                [],
                t("lab.weightTotal", {value: formatNumber(stats.weight, 1), power: formatNumber(stats.power)}),
            ),
        );
        box.appendChild(section(t("lab.values"), [values]));

        const release = this.element.querySelector(".release");
        const problem = labProblem(this.draft, state.done, year);
        if (stats.drive != null) {
            const unit = t(`units.${DRIVES[type][stats.drive].energy}`);
            values.append(
                el("li", [], t("lab.speed", {speed: formatNumber(stats.maxSpeed)})),
                el("li", [], t("lab.consumption", {value: formatNumber(stats.consumption, 2), unit})),
            );
            if (!driveAvailable(type, stats.drive, year)) {
                values.appendChild(
                    el("li", ["text-lose"], t("fleet.driveFrom", {year: DRIVES[type][stats.drive].year})),
                );
            }
            const design = labDesign(this.draft, state.done, year);
            values.appendChild(efficiencyItem(design, VEHICLES[type].cars?.min ?? 1, year));
            const production = el("ul", ["stats"]);
            for (const produced of PRODUCTION_STEPS) {
                const cost = formatNumber(unitCost(design, produced));
                production.appendChild(el("li", [], t("lab.unitCost", {number: produced + 1, cost})));
            }
            production.append(
                el("li", ["text-mute"], t("lab.material", {cost: formatNumber(design.material)})),
                el("li", [], t("lab.buildTime", {minutes: formatNumber(design.buildMinutes, 1)})),
                el("li", ["text-bus"], t("lab.fee", {cost: formatNumber(design.designFee)})),
            );
            box.appendChild(section(t("lab.production"), [production]));
            release.querySelector("span").textContent = t("lab.release", {cost: formatNumber(design.designFee)});
            release.disabled = problem != null || design.designFee > this.getCity().money;
        } else {
            release.querySelector("span").textContent = t("lab.release", {cost: "–"});
            release.disabled = true;
        }
        if (problem != null) box.appendChild(el("p", ["text-lose"], t(`errors.${problem}`)));
    }

    body() {
        const {name, type, parts} = this.draft;
        return {name: name.trim() || t("lab.newName", {type: t(`vehicles.${type}`)}), type, parts};
    }

    async save() {
        if (this.draft.id == null) {
            await this.onAction("POST", "/city/lab/designs", this.body());
            // the new draft is the last one
            const drafts = (this.getCity().lab?.designs ?? []).filter((d) => d.kind === "draft");
            this.draft.id = drafts.at(-1)?.id ?? null;
        } else {
            await this.onAction("PUT", `/city/lab/designs/${this.draft.id.slice(7)}`, this.body());
        }
    }

    async release() {
        await this.save();
        if (this.draft.id == null) return;
        await this.onAction("POST", `/city/lab/designs/${this.draft.id.slice(7)}/release`);
        if (this.getCity().lab?.designs.some((d) => d.id === this.draft.id && d.kind === "lab")) this.close();
    }
}
