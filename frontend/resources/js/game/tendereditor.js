import {BUS_SEGMENTS, DRIVES, MANUFACTURERS, TENDER_FEE, TENDER_LIMITS, VEHICLES} from "@shared/balancing.js";
import {driveAvailable, maxFuselage} from "@shared/era.js";
import {
    checkLayout,
    defaultLayout,
    designPrice,
    efficiencyClass,
    manufacturersFor,
    runningCost,
    seatsPerCar,
    tenderLimits,
} from "@shared/vehicles.js";
import {formatNumber, t} from "../i18n.js";
import {Blueprint} from "./blueprint.js";

const ROOF = [null, "ac"];

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

/**
 * List item with the efficiency class and the energy costs per km of a design.
 */
export function efficiencyItem(design, cars, year) {
    const efficiency = efficiencyClass(design, year);
    const item = el("li", ["flex", "items-center", "gap-2"]);
    const name = efficiency === "A+" ? "a-plus" : efficiency.toLowerCase();
    item.append(
        el("span", ["efficiency", `efficiency-${name}`], efficiency),
        el("span", [], t("fleet.running", {cost: formatNumber(runningCost(design, cars, year), 2)})),
    );
    return item;
}

/**
 * Editor for the wished vehicle of a tender: drive and parts are chosen in the blueprint view,
 * speed, consumption and price are set with sliders.
 */
export class TenderEditor {
    selected = null;
    viewing = null;

    /**
     * @param {HTMLFormElement} form
     * @param {(type: string, wishes: Object) => Promise} onSend
     * @param {() => number|undefined} getYear - Current year of the city.
     */
    constructor(form, onSend, getYear) {
        this.form = form;
        this.getYear = getYear;
        this.blueprint = new Blueprint(form.querySelector("canvas.blueprint"), (part) => {
            this.selected = part;
            this.renderInspector();
        });

        const type = form.querySelector("select[name=type]");
        for (const key of Object.keys(TENDER_LIMITS)) {
            const option = el("option", [], t(`vehicles.${key}`));
            option.value = key;
            type.appendChild(option);
        }
        type.addEventListener("change", () => this.reset(type.value));
        form.querySelector("input[name=doubleDecker]").addEventListener("change", (e) => {
            this.wish.layout.doubleDecker = e.target.checked;
            this.update();
        });
        form.querySelector(".back-to-wish").addEventListener("click", () => this.showWish());
        form.querySelector(".fee").textContent = t("fleet.tenderFee", {fee: formatNumber(TENDER_FEE)});
        form.addEventListener("submit", (e) => {
            e.preventDefault();
            const {type: kind, drive, layout, maxSpeed, consumption, price} = this.wish;
            onSend(kind, {drive, layout, maxSpeed, consumption, price});
        });
    }

    get drive() {
        return DRIVES[this.wish.type][this.wish.drive];
    }

    reset(type) {
        const drive = VEHICLES[type].defaultDrive;
        this.wish = {type, drive, layout: defaultLayout(type, drive)};
        this.form.querySelector("select[name=type]").value = type;
        this.setLimits();
        this.selected = null;
        this.blueprint.select(null);
        this.update();
    }

    /**
     * Puts the sliders in the middle of the ranges of the drive.
     */
    setLimits() {
        const middle = ([min, max]) => Math.round(((min + max) / 2) * 100) / 100;
        const limits = tenderLimits(this.wish.type, this.wish.drive, this.getYear());
        this.wish.maxSpeed = middle(limits.maxSpeed);
        this.wish.consumption = middle(limits.consumption);
        this.wish.price = Math.round(middle(limits.price) / 50) * 50;
        this.createSliders();
    }

    /**
     * Another drive: the layout is changed so it fits (special bodies have one deck, electric planes fly
     * with electric propellers on the straight wing and are small at first).
     */
    setDrive(drive) {
        this.wish.drive = drive;
        const layout = this.wish.layout;
        const entry = this.drive;
        if (this.wish.type === "plane") {
            layout.engine = entry.engine ?? (layout.engine === "eprop" ? "jet" : layout.engine);
            layout.wing = entry.wing ?? layout.wing;
            layout.fuselage = Math.max(Math.min(layout.fuselage, maxFuselage(drive, this.getYear())), 1);
        } else if (entry.body != null) {
            layout.doubleDecker = false;
        }
        this.setLimits();
        this.update();
    }

    createSliders() {
        const box = this.form.querySelector(".wish-sliders");
        box.replaceChildren();
        const unit = t(`units.${this.drive.energy}`);
        for (const [key, [min, max]] of Object.entries(tenderLimits(this.wish.type, this.wish.drive, this.getYear()))) {
            const row = el("label", ["slider-row"]);
            const value = el("b");
            const input = el("input");
            input.type = "range";
            Object.assign(input, {min, max, step: key === "consumption" ? 0.01 : key === "price" ? 50 : 1});
            input.value = this.wish[key];
            const show = () => {
                const digits = key === "consumption" ? 2 : 0;
                value.textContent = t(`fleet.unit.${key}`, {value: formatNumber(this.wish[key], digits), unit});
            };
            input.addEventListener("input", () => {
                this.wish[key] = Number(input.value);
                show();
                this.updateStats();
            });
            show();
            const head = el("div", ["flex", "justify-between", "gap-2"]);
            head.append(el("span", [], t(`fleet.wish.${key}`)), value);
            row.append(head, input);
            box.appendChild(row);
        }
    }

    /**
     * Shows an offer of a manufacturer in the blueprint, its own parts are highlighted.
     */
    showOffer(design) {
        this.viewing = design;
        this.blueprint.show(design, true);
        this.form.classList.add("viewing");
        this.form.querySelector(".viewing-title").textContent = t("fleet.viewingOffer", {
            name: design.name,
            maker: MANUFACTURERS[design.manufacturer].name,
        });
        this.form.scrollIntoView({behavior: "smooth"});
    }

    showWish() {
        this.viewing = null;
        this.form.classList.remove("viewing");
        this.blueprint.show({type: this.wish.type, drive: this.wish.drive, layout: this.wish.layout});
    }

    update() {
        const deck = this.form.querySelector(".double-decker");
        deck.classList.toggle("hidden", this.wish.type === "plane" || this.drive.body != null);
        deck.querySelector("input").checked = Boolean(this.wish.layout.doubleDecker);
        this.showWish();
        this.renderInspector();
        this.updateStats();
    }

    updateStats() {
        const {type, drive, layout, consumption} = this.wish;
        const year = this.getYear();
        const design = {type, drive, layout, consumption};
        const capacity = seatsPerCar(design);
        // the price a manufacturer of the drive would ask
        const maker = manufacturersFor(type, drive)[0];
        const estimate = designPrice(type, {...this.wish, capacity}, maker, drive, year);
        this.form
            .querySelector(".wish-stats")
            .replaceChildren(
                el("li", [], t(type === "train" ? "fleet.seatsPerCar" : "fleet.seats", {value: capacity})),
                el("li", [], t("fleet.estimate", {price: formatNumber(estimate)})),
                efficiencyItem(design, undefined, year),
            );
        // a bus needs at least one door and one wheel segment
        const valid = checkLayout(type, layout, drive) && driveAvailable(type, drive, year);
        this.form.querySelector("button[type=submit]").disabled = !valid;
        this.form.querySelector(".layout-error").classList.toggle("hidden", checkLayout(type, layout, drive));
    }

    /**
     * Options of a part, depending on the drive: [label key, values].
     */
    partOptions(role) {
        const entry = this.drive;
        if (this.wish.type === "bus") {
            const options = {
                front: [["front", [1, 2, 3]]],
                rear: [["rear", [1, 2]]],
                segment: [
                    ["segment", ["w", "d", "r"]],
                    ["roof", ROOF],
                ],
                roof: [["roof", ROOF]],
            };
            return options[role] ?? [];
        }
        if (this.wish.type === "train") {
            // steam engines, maglevs and hyperloops have their own body
            if (entry.body != null) return [];
            const options = {
                cab: [
                    ["front", [1, 2, 3]],
                    ["deck", [false, true]],
                ],
                car: [["deck", [false, true]]],
                roof: [["trainRoof", ROOF]],
            };
            return options[role] ?? [];
        }
        const fuselages = [1, 2, 3].filter((size) => size <= maxFuselage(this.wish.drive, this.getYear()));
        const options = {
            fuselage: [["fuselage", fuselages]],
            nose: [["nose", [1, 2]]],
            tail: [["fin", [1, 2]]],
            fin: [["fin", [1, 2]]],
            wing: [["wing", entry.wing != null ? [entry.wing] : [1, 2]]],
            engine: [["engine", entry.engine != null ? [entry.engine] : ["jet", "prop"]]],
        };
        return options[role] ?? [];
    }

    renderDrives(box) {
        const year = this.getYear();
        const row = el("div", ["option-row"]);
        row.appendChild(el("span", ["text-mute"], t("fleet.option.drive")));
        for (const [drive, entry] of Object.entries(DRIVES[this.wish.type])) {
            const available = driveAvailable(this.wish.type, drive, year);
            let label = t(`drives.${this.wish.type}.${drive}`);
            if (!available) label += ` (${t("fleet.driveFrom", {year: entry.year})})`;
            const button = el("button", ["outlined", "small"], label);
            button.type = "button";
            button.disabled = !available;
            button.classList.toggle("active", this.wish.drive === drive);
            button.addEventListener("click", () => this.setDrive(drive));
            row.appendChild(button);
        }
        box.append(row, el("p", ["text-mute", "hint"], t(`driveHints.${this.wish.type}.${this.wish.drive}`)));
    }

    /**
     * The drive and the options of the selected part.
     */
    renderInspector() {
        const box = this.form.querySelector(".part-options");
        box.replaceChildren();
        this.renderDrives(box);
        const part = this.selected;
        const options = part == null ? [] : this.partOptions(part.role);
        if (options.length === 0) {
            const special = part != null && this.drive.body != null && ["cab", "car"].includes(part.role);
            if (part?.role !== "drive")
                box.appendChild(el("p", ["text-mute"], t(special ? "fleet.bodyHint" : "fleet.pickPart")));
            return;
        }
        box.appendChild(el("h4", ["font-bold"], t(`fleet.part.${part.role}`, {number: (part.index ?? 0) + 1})));
        for (const [key, values] of options) {
            const row = el("div", ["option-row"]);
            row.appendChild(el("span", ["text-mute"], t(`fleet.option.${key}`)));
            for (const value of values) {
                const button = el("button", ["outlined", "small"], t(`fleet.choice.${key}.${value}`));
                button.type = "button";
                button.classList.toggle("active", this.value(key) === value);
                button.addEventListener("click", () => {
                    this.setValue(key, value);
                    this.update();
                });
                row.appendChild(button);
            }
            box.appendChild(row);
        }
        if (part.role === "segment") {
            const actions = el("div", ["option-row"]);
            const segments = this.wish.layout.segments;
            const add = el("button", ["outlined", "small"], t("fleet.addSegment"));
            add.type = "button";
            add.disabled = segments.length >= BUS_SEGMENTS[1];
            add.addEventListener("click", () => this.changeSegments(part.index, 1));
            const remove = el("button", ["outlined", "small"], t("fleet.removeSegment"));
            remove.type = "button";
            remove.disabled = segments.length <= BUS_SEGMENTS[0];
            remove.addEventListener("click", () => this.changeSegments(part.index, -1));
            actions.append(add, remove);
            box.appendChild(actions);
        }
    }

    value(key) {
        const layout = this.wish.layout;
        const index = this.selected?.index;
        if (key === "segment") return layout.segments[index];
        if (key === "roof") return layout.roof?.[index] ?? null;
        if (key === "deck") return Boolean(layout.doubleDecker);
        if (key === "trainRoof") return layout.roof ?? null;
        return layout[key];
    }

    setValue(key, value) {
        const layout = this.wish.layout;
        const index = this.selected?.index;
        if (key === "segment") {
            layout.segments = layout.segments.slice(0, index) + value + layout.segments.slice(index + 1);
        } else if (key === "roof") {
            layout.roof = {...layout.roof};
            if (value == null) delete layout.roof[index];
            else layout.roof[index] = value;
        } else if (key === "deck") {
            layout.doubleDecker = value;
        } else if (key === "trainRoof") {
            layout.roof = value;
        } else {
            layout[key] = value;
        }
    }

    /**
     * Inserts a window segment after the selected one (direction 1) or removes it (-1).
     * Roof parts behind the change move with their segments.
     */
    changeSegments(index, direction) {
        const layout = this.wish.layout;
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
        this.blueprint.select(this.selected);
        this.update();
    }
}
