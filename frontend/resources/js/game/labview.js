import {RESEARCH} from "@shared/balancing.js";
import {researchDuration, researchProblem, researchState, techGroup, unitCost} from "@shared/research.js";
import {formatNumber, t} from "../i18n.js";
import {holdToConfirm} from "../components/holdbutton.js";

const GROUPS = ["bus", "train", "plane", "performance", "production"];
const TYPES = ["bus", "train", "plane"];
const TICK_MS = 1000;
// the price that is suggested for the market, compared with building the next one
const OFFER_MARGIN = 1.5;

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function button(label, classes, onClick = null) {
    const b = el("button", classes);
    if (classes.includes("rounded")) b.appendChild(el("span", [], label));
    else b.textContent = label;
    b.type = "button";
    if (onClick != null) b.addEventListener("click", onClick);
    return b;
}

function minutes(ms) {
    return Math.max(Math.ceil(ms / 60000), 1);
}

/**
 * The lab tab of the company window: what can be researched, what runs and the own designs.
 */
export class LabView {
    /**
     * @param {HTMLElement} element
     * @param {Object} options
     * @param {(method: string, url: string, body?: Object) => Promise} options.onAction
     * @param {(design: Object|null, type: string) => void} options.onDesign - Opens the workshop.
     * @param {() => void} options.onMarket - Shows the market, where own designs are bought.
     */
    constructor(element, {onAction, onDesign, onMarket}) {
        this.element = element;
        this.onAction = onAction;
        this.onDesign = onDesign;
        this.onMarket = onMarket;
        // the bars of running research move on their own, a finished one shows the whole list again
        setInterval(() => this.tick(), TICK_MS);
    }

    labLevel() {
        return Math.max(0, ...this.city.objects.filter((o) => o.type === "tech_lab").map((o) => o.level));
    }

    render(city) {
        this.city = city;
        const lab = city.lab ?? {research: [], designs: []};
        const now = Date.now();
        const state = researchState(lab.research, now);
        this.nextDone = Math.min(Infinity, ...state.running.map((r) => r.ready_at));
        const level = this.labLevel();

        const status =
            level === 0 ? t("lab.noLab") : t("lab.status", {level, running: state.running.length, slots: level});
        this.element.replaceChildren(el("p", [level === 0 ? "text-lose" : "text-mute"], status));

        this.element.appendChild(el("h3", ["font-bold"], t("lab.research")));
        for (const group of GROUPS) {
            const techs = Object.keys(RESEARCH).filter((tech) => techGroup(tech) === group);
            this.element.appendChild(el("h4", ["font-bold", "mt-2"], t(`lab.group.${group}`)));
            const grid = el("div", ["research-grid"]);
            for (const tech of techs) grid.appendChild(this.techCard(tech, state, level, now));
            this.element.appendChild(grid);
        }
        this.element.appendChild(this.designList(lab.designs));
    }

    techCard(tech, state, level, now) {
        const entry = RESEARCH[tech];
        const card = el("div", ["research-card"]);
        card.append(
            el("b", [], t(`research.${tech}.name`)),
            el("p", ["text-mute"], t(`research.${tech}.info`)),
            el(
                "div",
                ["text-mute"],
                t("lab.costTime", {
                    cost: formatNumber(entry.cost),
                    minutes: minutes(researchDuration(tech, Math.max(level, 1))),
                }),
            ),
        );
        const running = state.running.find((r) => r.tech === tech);
        if (state.done.has(tech)) {
            card.classList.add("done");
            card.appendChild(el("div", ["text-win"], t("lab.done")));
        } else if (running != null) {
            card.classList.add("running");
            const bar = el("div", ["progress"]);
            const fill = el("div", ["fill"]);
            fill.dataset.start = running.started_at;
            fill.dataset.end = running.ready_at;
            bar.appendChild(fill);
            card.append(bar, el("div", ["text-bus", "left"]));
            this.paintProgress(fill, now);
        } else {
            const problem = level === 0 ? "no_lab" : researchProblem(tech, state, level);
            if (problem === "requires_research") {
                const names = entry.requires.filter((r) => !state.done.has(r)).map((r) => t(`research.${r}.name`));
                card.classList.add("locked");
                card.appendChild(el("div", ["text-mute"], t("lab.requires", {names: names.join(", ")})));
            } else {
                const start = button(t("lab.start"), ["outlined", "small"], () =>
                    this.onAction("POST", "/city/lab/research", {tech}),
                );
                start.disabled = problem != null || entry.cost > this.city.money;
                if (problem === "lab_busy") start.title = t("errors.lab_busy");
                card.appendChild(start);
            }
        }
        return card;
    }

    paintProgress(fill, now) {
        const start = Number(fill.dataset.start);
        const end = Number(fill.dataset.end);
        const share = Math.min(Math.max((now - start) / (end - start), 0), 1);
        // in steps of 5 % like a pixel bar
        fill.style.width = `${Math.floor(share * 20) * 5}%`;
        fill.parentElement.nextElementSibling.textContent = t("lab.left", {minutes: minutes(end - now)});
    }

    tick() {
        if (this.city == null || this.element.offsetParent == null) return;
        const now = Date.now();
        if (now >= this.nextDone) {
            this.render(this.city);
            return;
        }
        this.element.querySelectorAll(".research-card .fill").forEach((fill) => this.paintProgress(fill, now));
    }

    designList(designs) {
        const box = el("div", ["flex", "flex-col", "gap-2", "mt-4"]);
        box.appendChild(el("h3", ["font-bold"], t("lab.designs")));
        box.appendChild(el("p", ["text-mute", "hint"], t("lab.designsHint")));
        const create = el("div", ["flex", "flex-wrap", "gap-2"]);
        for (const type of TYPES) {
            create.appendChild(
                button(t("lab.newDesign", {type: t(`vehicles.${type}`)}), ["outlined", "small"], () =>
                    this.onDesign(null, type),
                ),
            );
        }
        box.appendChild(create);
        if (designs.length === 0) box.appendChild(el("p", ["text-mute"], t("lab.noDesigns")));
        for (const design of designs) {
            const row = el("div", ["design-row"]);
            row.appendChild(el("b", ["grow"], design.name));
            row.appendChild(el("span", ["text-mute"], t(`vehicles.${design.type}`)));
            if (design.kind === "draft") {
                row.append(
                    el("span", ["text-mute"], t("lab.draft")),
                    button(t("lab.edit"), ["outlined", "small"], () => this.onDesign(design, design.type)),
                    holdToConfirm(button(t("lab.deleteDraft"), ["outlined", "small", "danger"]), () =>
                        this.onAction("DELETE", `/city/lab/designs/${design.id.slice(7)}`),
                    ),
                );
            } else {
                row.append(
                    el(
                        "span",
                        ["text-win"],
                        t("lab.built", {count: design.produced, cost: formatNumber(unitCost(design, design.produced))}),
                    ),
                    button(t("lab.toMarket"), ["outlined", "small"], () => this.onMarket()),
                );
                row.appendChild(this.offerControls(design));
            }
            box.appendChild(row);
        }
        box.appendChild(this.productionList());
        return box;
    }

    /**
     * A price for the other companies, they can order the design then and the lab builds it for them.
     */
    offerControls(design) {
        const form = el("form", ["offer", "flex", "flex-wrap", "items-center", "gap-2"]);
        const input = el("input", ["small"]);
        input.type = "number";
        input.min = "1";
        input.step = "100";
        input.value = String(design.marketPrice ?? Math.round(unitCost(design, design.produced) * OFFER_MARGIN));
        input.setAttribute("aria-label", t("lab.offerPrice"));
        const offered = design.marketPrice != null;
        form.append(
            el("span", [offered ? "text-win" : "text-mute"], offered ? t("lab.offered") : t("lab.offerPrice")),
            input,
            button(offered ? t("lab.changeOffer") : t("lab.offer"), ["outlined", "small"]),
        );
        form.querySelector("button").type = "submit";
        form.addEventListener("submit", (e) => {
            e.preventDefault();
            const price = Math.round(Number(input.value));
            if (price > 0) this.onAction("PUT", `/city/lab/designs/${design.id.slice(7)}/offer`, {price});
        });
        if (offered) {
            form.appendChild(
                button(t("lab.withdraw"), ["outlined", "small"], () =>
                    this.onAction("PUT", `/city/lab/designs/${design.id.slice(7)}/offer`, {price: null}),
                ),
            );
        }
        return form;
    }

    /** What the lab builds for other companies right now. */
    productionList() {
        const box = el("div", ["flex", "flex-col", "gap-2"]);
        const production = this.city.production ?? [];
        if (production.length === 0) return box;
        box.appendChild(el("h4", ["font-bold"], t("lab.orders")));
        const now = Date.now();
        for (const order of production) {
            box.appendChild(
                el(
                    "div",
                    ["design-row"],
                    t("lab.orderFor", {
                        name: order.design?.name ?? "",
                        buyer: order.buyer,
                        minutes: Math.max(Math.ceil((order.ready_at - now) / 60000), 0),
                        profit: formatNumber(order.price - order.cost),
                    }),
                ),
            );
        }
        return box;
    }
}
