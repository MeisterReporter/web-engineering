import * as THREE from "three";
import {BUS_SEGMENTS, DRIVES, OWN_DESIGN, VEHICLES} from "@shared/balancing.js";
import {driveAvailable, gameYear} from "@shared/era.js";
import {labDesign, labOptions, labProblem, researchState, unitCost, unlockingTech} from "@shared/research.js";
import {assembleVehicle, checkLayout, defaultLayout, vehicleCapacity} from "@shared/vehicles.js";
import {api} from "../api.js";
import {formatNumber, t} from "../i18n.js";
import {holdToConfirm} from "../components/holdbutton.js";
import {model} from "./models.js";
import {efficiencyItem} from "./tendereditor.js";
import {themeColor} from "./theme.js";
import {tint} from "./vehiclemodel.js";

const MIN_PITCH = 0.08;
const MAX_PITCH = 1.3;
const DRAG_THRESHOLD = 5;
// option keys of the parts panel per vehicle type, see fleet.option in the language files
const KEYS = {
    bus: ["front", "rear", "deck"],
    train: ["front", "deck", "trainRoof"],
    plane: ["fuselage", "nose", "wing", "engine", "fin"],
};
// which option keys belong to a clicked part
const ROLE_KEYS = {
    front: ["front"],
    rear: ["rear"],
    segment: ["segment", "roof"],
    roof: ["roof"],
    cab: ["front", "deck"],
    car: ["deck"],
    fuselage: ["fuselage"],
    nose: ["nose"],
    tail: ["fin"],
    fin: ["fin"],
    wing: ["wing"],
    engine: ["engine"],
};
// option key -> slot of the lab options
const SLOT = {segment: "segments", deck: "doubleDecker", trainRoof: "roof"};
const PRODUCTION_STEPS = [0, 9, 49];

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

/**
 * The vehicle on the floor of the workshop: solid parts in the colors of the company. A click selects a
 * part, it gets a frame. Dragging turns the view, the wheel zooms.
 */
class WorkshopView {
    yaw = -0.8;
    pitch = 0.4;
    zoom = 1;
    selected = null;
    hovered = null;
    pickables = [];

    constructor(canvas, onSelect) {
        this.canvas = canvas;
        this.onSelect = onSelect;
        this.renderer = new THREE.WebGLRenderer({canvas, antialias: true});
        this.scene = new THREE.Scene();
        this.scene.background = themeColor("--color-bg");
        this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 60);
        const grid = new THREE.GridHelper(8, 32, themeColor("--color-line-hi"), themeColor("--color-line"));
        this.scene.add(grid);
        const sun = new THREE.DirectionalLight(0xffffff, 2);
        sun.position.set(3, 5, 2);
        this.scene.add(sun, new THREE.HemisphereLight(0xffffff, themeColor("--color-line"), 1.3));
        this.vehicle = new THREE.Group();
        this.scene.add(this.vehicle);
        this.frames = new THREE.Group();
        this.vehicle.add(this.frames);
        this.raycaster = new THREE.Raycaster();
        this.colors = {selected: themeColor("--color-bus"), hovered: themeColor("--color-ink")};

        let start = null;
        canvas.addEventListener("pointerdown", (e) => {
            start = {x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, dragged: false};
            canvas.setPointerCapture(e.pointerId);
        });
        canvas.addEventListener("pointermove", (e) => {
            if (start == null) {
                this.hover(this.partAt(e));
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
                const part = this.partAt(e);
                this.select(part);
                this.onSelect(part);
            }
            start = null;
        });
        canvas.addEventListener("wheel", (e) => {
            e.preventDefault();
            this.zoom = THREE.MathUtils.clamp(this.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.4, 3);
            this.render();
        });
        new ResizeObserver(() => this.render()).observe(canvas);
    }

    show(design) {
        this.vehicle.clear();
        this.frames.clear();
        this.vehicle.add(this.frames);
        this.vehicle.position.set(0, 0, 0);
        this.pickables = [];
        const cars = design.type === "train" ? 2 : 1;
        let offset = 0;
        for (const unit of assembleVehicle(design, cars)) {
            for (const part of unit.parts) {
                const group = new THREE.Group();
                group.position.set(part.x, part.z, -part.y + offset);
                group.rotation.y = part.rot;
                group.userData = {role: part.role, index: part.index};
                const mesh = model(part.name);
                tint(mesh, OWN_DESIGN.colors);
                group.add(mesh);
                mesh.traverse((child) => {
                    if (child.isMesh) {
                        child.userData.part = group;
                        this.pickables.push(child);
                    }
                });
                this.vehicle.add(group);
            }
            offset += unit.length;
        }
        const box = new THREE.Box3().setFromObject(this.vehicle);
        const center = box.getCenter(new THREE.Vector3());
        this.vehicle.position.set(-center.x, -box.min.y, -center.z);
        this.target = new THREE.Vector3(0, (box.max.y - box.min.y) / 2, 0);
        this.radius = box.getSize(new THREE.Vector3()).length() / 2;
        this.paint();
        this.render();
    }

    partAt(event) {
        const rect = this.canvas.getBoundingClientRect();
        const pointer = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(pointer, this.camera);
        const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
        if (hit == null) return null;
        const {role, index} = hit.object.userData.part.userData;
        return ROLE_KEYS[role] == null ? null : {role, index};
    }

    same(a, b) {
        return a != null && b != null && a.role === b.role && a.index === b.index;
    }

    /**
     * Frames around the selected and the hovered part.
     */
    paint() {
        for (const frame of this.frames.children) frame.geometry.dispose();
        this.frames.clear();
        this.vehicle.updateMatrixWorld(true);
        const inverse = this.vehicle.matrixWorld.clone().invert();
        for (const group of this.vehicle.children) {
            if (group === this.frames) continue;
            const part = group.userData;
            const color = this.same(part, this.selected)
                ? this.colors.selected
                : this.same(part, this.hovered)
                  ? this.colors.hovered
                  : null;
            if (color == null) continue;
            group.traverse((child) => {
                if (!child.isMesh) return;
                const edges = new THREE.LineSegments(
                    new THREE.EdgesGeometry(child.geometry, 30),
                    new THREE.LineBasicMaterial({color, depthTest: false}),
                );
                edges.applyMatrix4(child.matrixWorld);
                edges.applyMatrix4(inverse);
                this.frames.add(edges);
            });
        }
    }

    select(part) {
        this.selected = part;
        this.paint();
        this.render();
    }

    hover(part) {
        if (this.same(part, this.hovered) || (part == null && this.hovered == null)) return;
        this.hovered = part;
        this.canvas.style.cursor = part == null ? "grab" : "pointer";
        this.paint();
        this.render();
    }

    render() {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        if (width === 0 || height === 0 || this.target == null) return;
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
 * The design office of the lab: a vehicle is put together from the researched parts, the panels at the
 * sides show its values and what building it costs. Drafts are saved, a release starts the production.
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
        this.view = new WorkshopView(element.querySelector(".workshop-view"), (part) => {
            this.selected = part;
            this.renderParts();
        });
        this.name = element.querySelector(".workshop-name");
        this.name.addEventListener("input", () => (this.draft.name = this.name.value));
        element.querySelector(".close").addEventListener("click", () => this.close());
        element.querySelector(".save").addEventListener("click", () => this.save());
        holdToConfirm(element.querySelector(".release"), () => this.release());
        for (const side of element.querySelectorAll(".workshop-side")) {
            side.querySelector(".side-toggle").addEventListener("click", () => {
                side.classList.toggle("collapsed");
                this.view.render();
            });
        }
        addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !this.element.classList.contains("hidden")) this.close();
        });
    }

    research() {
        const city = this.getCity();
        return {state: researchState(city.lab?.research ?? [], Date.now()), year: gameYear(city.founded, Date.now())};
    }

    /**
     * Opens a draft, or a new one of a type with the parts that are researched.
     *
     * @param {Object|null} design - A draft from the lab.
     * @param {string} type
     */
    async open(design, type) {
        // the research decides what can be used, it is loaded with the company window otherwise
        const city = this.getCity();
        if (city.lab == null) city.lab = await api("GET", "/city/lab");
        if (design != null) {
            this.draft = {
                id: design.id,
                name: design.name,
                type,
                drive: design.drive,
                layout: structuredClone(design.layout),
            };
        } else {
            const {state, year} = this.research();
            const options = labOptions(type, state.done);
            const drive = options.drives.find((d) => driveAvailable(type, d, year)) ?? VEHICLES[type].defaultDrive;
            const layout = defaultLayout(type, drive);
            for (const key of KEYS[type]) {
                const allowed = options[SLOT[key] ?? key];
                if (allowed?.length > 0 && !allowed.includes(this.value(key, layout))) {
                    this.setValue(key, allowed[0], layout);
                }
            }
            this.draft = {id: null, name: t("lab.newName", {type: t(`vehicles.${type}`)}), type, drive, layout};
        }
        this.selected = null;
        this.view.selected = null;
        this.name.value = this.draft.name;
        this.element.classList.remove("hidden");
        this.update();
    }

    close() {
        this.element.classList.add("hidden");
    }

    value(key, layout = this.draft.layout) {
        const index = this.selected?.index;
        if (key === "segment") return layout.segments[index];
        if (key === "roof") return this.draft?.type === "bus" ? (layout.roof?.[index] ?? null) : (layout.roof ?? null);
        if (key === "deck") return Boolean(layout.doubleDecker);
        if (key === "trainRoof") return layout.roof ?? null;
        return layout[key];
    }

    setValue(key, value, layout = this.draft.layout) {
        const index = this.selected?.index;
        if (key === "segment") {
            layout.segments = layout.segments.slice(0, index) + value + layout.segments.slice(index + 1);
        } else if (key === "roof" && (this.draft?.type ?? "bus") === "bus") {
            layout.roof = {...layout.roof};
            if (value == null) delete layout.roof[index];
            else layout.roof[index] = value;
        } else if (key === "deck") {
            layout.doubleDecker = value;
        } else if (key === "trainRoof" || key === "roof") {
            layout.roof = value;
        } else {
            layout[key] = value;
        }
    }

    setDrive(drive) {
        const entry = DRIVES[this.draft.type][drive];
        this.draft.drive = drive;
        const layout = this.draft.layout;
        if (entry.engine != null) layout.engine = entry.engine;
        if (entry.wing != null) layout.wing = entry.wing;
        if (this.draft.type === "plane" && entry.engine == null && layout.engine === "eprop") layout.engine = "prop";
        if (entry.body != null) layout.doubleDecker = false;
        this.update();
    }

    update() {
        const valid = checkLayout(this.draft.type, this.draft.layout, this.draft.drive);
        if (valid) this.view.show({...this.draft, manufacturer: null});
        this.renderDrives();
        this.renderParts();
        this.renderInfo(valid);
    }

    /** A button for every drive, the ones that are not researched (or too new) can't be picked. */
    renderDrives() {
        const box = this.element.querySelector(".workshop-drives");
        box.replaceChildren();
        const {state, year} = this.research();
        const options = labOptions(this.draft.type, state.done);
        for (const drive of Object.keys(DRIVES[this.draft.type])) {
            const button = el("button", ["outlined", "small"], t(`drives.${this.draft.type}.${drive}`));
            button.type = "button";
            button.classList.toggle("active", this.draft.drive === drive);
            const tech = unlockingTech(this.draft.type, "drives", drive);
            if (!driveAvailable(this.draft.type, drive, year)) {
                button.disabled = true;
                button.title = t("fleet.driveFrom", {year: DRIVES[this.draft.type][drive].year});
            } else if (!options.drives.includes(drive)) {
                button.disabled = true;
                button.title = t("lab.needs", {name: t(`research.${tech}.name`)});
            }
            button.addEventListener("click", () => this.setDrive(drive));
            box.appendChild(button);
        }
    }

    optionRow(key) {
        const {state} = this.research();
        const options = labOptions(this.draft.type, state.done);
        const row = el("div", ["option-row"]);
        row.appendChild(el("span", ["text-mute"], t(`fleet.option.${key}`)));
        const values = this.allValues(key);
        for (const value of values) {
            const button = el("button", ["outlined", "small"], t(`fleet.choice.${key}.${value}`));
            button.type = "button";
            button.classList.toggle("active", this.value(key) === value);
            const allowed = options[SLOT[key] ?? key] ?? [];
            if (!allowed.includes(value)) {
                const tech = unlockingTech(this.draft.type, SLOT[key] ?? key, value);
                button.disabled = true;
                button.title = tech == null ? "" : t("lab.needs", {name: t(`research.${tech}.name`)});
            }
            button.addEventListener("click", () => {
                this.setValue(key, value);
                this.update();
            });
            row.appendChild(button);
        }
        return row;
    }

    allValues(key) {
        const type = this.draft.type;
        if (key === "front") return [1, 2, 3];
        if (key === "rear") return [1, 2];
        if (key === "segment") return ["w", "d", "r"];
        if (key === "roof") return type === "bus" ? [null, "ac", "battery"] : [null, "ac"];
        if (key === "deck") return [false, true];
        if (key === "trainRoof") return [null, "ac"];
        if (key === "fuselage") return [1, 2, 3];
        if (key === "engine") return ["prop", "jet", "eprop"];
        return [1, 2];
    }

    /**
     * The parts of the vehicle on the left. A clicked part shows its options at the top.
     */
    renderParts() {
        const box = this.element.querySelector(".workshop-parts .side-content");
        box.replaceChildren(el("h3", ["font-bold"], t("lab.parts")));
        const part = this.selected;
        if (part != null && ROLE_KEYS[part.role] != null) {
            const focus = el("div", ["part-focus"]);
            focus.appendChild(el("h4", ["font-bold"], t(`fleet.part.${part.role}`, {number: (part.index ?? 0) + 1})));
            for (const key of ROLE_KEYS[part.role]) {
                if (key === "deck" && DRIVES[this.draft.type][this.draft.drive].body != null) continue;
                focus.appendChild(this.optionRow(key));
            }
            if (part.role === "segment") focus.appendChild(this.segmentButtons(part.index));
            box.appendChild(focus);
        } else {
            box.appendChild(el("p", ["text-mute", "hint"], t("lab.pickPart")));
        }
        for (const key of KEYS[this.draft.type]) {
            if (key === "deck" && DRIVES[this.draft.type][this.draft.drive].body != null) continue;
            box.appendChild(this.optionRow(key));
        }
    }

    segmentButtons(index) {
        const row = el("div", ["option-row"]);
        const segments = this.draft.layout.segments;
        const add = el("button", ["outlined", "small"], t("fleet.addSegment"));
        add.type = "button";
        add.disabled = segments.length >= BUS_SEGMENTS[1];
        add.addEventListener("click", () => this.changeSegments(index, 1));
        const remove = el("button", ["outlined", "small"], t("fleet.removeSegment"));
        remove.type = "button";
        remove.disabled = segments.length <= BUS_SEGMENTS[0];
        remove.addEventListener("click", () => this.changeSegments(index, -1));
        row.append(add, remove);
        return row;
    }

    changeSegments(index, direction) {
        const layout = this.draft.layout;
        const roof = {};
        for (const [key, part] of Object.entries(layout.roof ?? {})) {
            const i = Number(key);
            if (direction < 0 && i === index) continue;
            roof[i > index ? i + direction : i] = part;
        }
        layout.roof = roof;
        layout.segments =
            direction > 0
                ? layout.segments.slice(0, index + 1) + "w" + layout.segments.slice(index + 1)
                : layout.segments.slice(0, index) + layout.segments.slice(index + 1);
        this.selected = direction > 0 ? {role: "segment", index: index + 1} : null;
        this.view.selected = this.selected;
        this.update();
    }

    /**
     * Values and costs on the right, in sections that can be closed.
     */
    renderInfo(valid) {
        const box = this.element.querySelector(".workshop-info .side-content");
        box.replaceChildren();
        const release = this.element.querySelector(".release");
        if (!valid) {
            box.appendChild(el("p", ["text-lose"], t("lab.invalid")));
            release.disabled = true;
            return;
        }
        const {state, year} = this.research();
        const design = labDesign(this.draft, state.done, year);
        const section = (title, open, children) => {
            const details = el("details", ["info-section"]);
            details.open = open;
            details.append(el("summary", ["font-bold"], title), ...children);
            return details;
        };
        const stats = el("ul", ["stats"]);
        const unit = t(`units.${DRIVES[design.type][design.drive].energy}`);
        stats.append(
            el("li", [], t("lab.capacity", {count: vehicleCapacity(design, VEHICLES[design.type].cars?.min ?? 1)})),
            el("li", [], t("lab.speed", {speed: formatNumber(design.maxSpeed)})),
            el("li", [], t("lab.consumption", {value: formatNumber(design.consumption, 2), unit})),
            efficiencyItem(design, VEHICLES[design.type].cars?.min ?? 1, year),
        );
        const production = el("ul", ["stats"]);
        for (const produced of PRODUCTION_STEPS) {
            production.appendChild(
                el("li", [], t("lab.unitCost", {number: produced + 1, cost: formatNumber(unitCost(design, produced))})),
            );
        }
        production.append(
            el("li", ["text-mute"], t("lab.material", {cost: formatNumber(design.material)})),
            el("li", [], t("lab.buildTime", {minutes: formatNumber(design.buildMinutes, 1)})),
            el("li", ["text-bus"], t("lab.fee", {cost: formatNumber(design.designFee)})),
        );
        box.append(
            section(t("lab.values"), true, [stats]),
            section(t("lab.production"), true, [production]),
            section(t("lab.drive"), false, [el("p", ["text-mute"], t(`driveHints.${design.type}.${design.drive}`))]),
        );
        const problem = labProblem(this.draft, state.done, year);
        if (problem != null) box.appendChild(el("p", ["text-lose"], t(`errors.${problem}`)));
        release.querySelector("span").textContent = t("lab.release", {cost: formatNumber(design.designFee)});
        release.disabled = problem != null || design.designFee > this.getCity().money;
    }

    body() {
        const {name, type, drive, layout} = this.draft;
        return {name: name.trim() || t("lab.newName", {type: t(`vehicles.${type}`)}), type, drive, layout};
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
