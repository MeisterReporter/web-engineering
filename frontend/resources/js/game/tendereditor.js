import {BUS_SEGMENTS, MANUFACTURERS, TENDER_FEE, TENDER_LIMITS} from "@shared/balancing.js";
import {checkLayout, defaultLayout, designPrice, seatsPerCar} from "@shared/vehicles.js";
import {formatNumber, t} from "../i18n.js";
import {Blueprint} from "./blueprint.js";

/**
 * Options of a part in the editor: label key and the layout values to choose from.
 */
const OPTIONS = {
    bus: {
        front: [["front", [1, 2, 3]]],
        rear: [["rear", [1, 2]]],
        segment: [
            ["segment", ["w", "d", "r"]],
            ["roof", [null, "ac", "battery"]],
        ],
        roof: [["roof", [null, "ac", "battery"]]],
    },
    train: {
        cab: [
            ["front", [1, 2, 3]],
            ["deck", [false, true]],
        ],
        car: [["deck", [false, true]]],
        roof: [["trainRoof", ["pantograph", "ac", null]]],
    },
    plane: {
        fuselage: [["fuselage", [1, 2, 3]]],
        nose: [["nose", [1, 2]]],
        tail: [["fin", [1, 2]]],
        fin: [["fin", [1, 2]]],
        wing: [["wing", [1, 2]]],
        engine: [["engine", ["jet", "prop"]]],
    },
};

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

/**
 * Editor for the wished vehicle of a tender: the vehicle is put together in the blueprint view,
 * speed, consumption and price are set with sliders.
 */
export class TenderEditor {
    selected = null;
    viewing = null;

    /**
     * @param {HTMLFormElement} form
     * @param {(type: string, wishes: Object) => Promise} onSend
     */
    constructor(form, onSend) {
        this.form = form;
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
            const {type: kind, layout, maxSpeed, consumption, price} = this.wish;
            onSend(kind, {layout, maxSpeed, consumption, price});
        });
    }

    reset(type) {
        const limits = TENDER_LIMITS[type];
        const middle = ([min, max]) => Math.round(((min + max) / 2) * 100) / 100;
        this.wish = {
            type,
            layout: defaultLayout(type),
            maxSpeed: middle(limits.maxSpeed),
            consumption: middle(limits.consumption),
            price: middle(limits.price),
        };
        this.selected = null;
        this.blueprint.select(null);
        this.createSliders();
        this.update();
    }

    createSliders() {
        const box = this.form.querySelector(".wish-sliders");
        box.replaceChildren();
        for (const [key, [min, max]] of Object.entries(TENDER_LIMITS[this.wish.type])) {
            const row = el("label", ["slider-row"]);
            const value = el("b");
            const input = el("input");
            input.type = "range";
            Object.assign(input, {min, max, step: key === "consumption" ? 0.01 : key === "price" ? 50 : 1});
            input.value = this.wish[key];
            const show = () => {
                const digits = key === "consumption" ? 2 : 0;
                value.textContent = t(`fleet.unit.${key}.${this.wish.type}`, {
                    value: formatNumber(this.wish[key], digits),
                });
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
        this.blueprint.show({type: this.wish.type, layout: this.wish.layout});
    }

    update() {
        const deck = this.form.querySelector(".double-decker");
        deck.classList.toggle("hidden", this.wish.type === "plane");
        deck.querySelector("input").checked = Boolean(this.wish.layout.doubleDecker);
        this.showWish();
        this.renderInspector();
        this.updateStats();
    }

    updateStats() {
        const design = {type: this.wish.type, layout: this.wish.layout};
        const capacity = seatsPerCar(design);
        // the price an average manufacturer would ask
        const estimate = designPrice(this.wish.type, {...this.wish, capacity}, "mam");
        const stats = this.form.querySelector(".wish-stats");
        stats.replaceChildren(
            el("li", [], t(this.wish.type === "train" ? "fleet.seatsPerCar" : "fleet.seats", {value: capacity})),
            el("li", [], t("fleet.estimate", {price: formatNumber(estimate)})),
        );
        // a bus needs at least one door and one wheel segment
        const valid = checkLayout(this.wish.type, this.wish.layout);
        this.form.querySelector("button[type=submit]").disabled = !valid;
        this.form.querySelector(".layout-error").classList.toggle("hidden", valid);
    }

    /**
     * Options of the selected part.
     */
    renderInspector() {
        const box = this.form.querySelector(".part-options");
        box.replaceChildren();
        const part = this.selected;
        const options = part == null ? null : OPTIONS[this.wish.type][part.role];
        if (options == null) {
            box.appendChild(el("p", ["text-mute"], t("fleet.pickPart")));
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
        if (key === "trainRoof") return layout.roof;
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
