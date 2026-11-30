import {LAWS, POLITICS} from "@shared/balancing.js";
import {bribeCost} from "@shared/politics.js";
import {api} from "../api.js";
import {formatNumber, t} from "../i18n.js";
import {drawPortrait} from "./portrait.js";

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function button(label, classes, onClick) {
    const b = el("button", classes, label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
}

/**
 * The politics window: the politicians of the city, how much they like the company, and the laws the
 * company can make with the majority.
 */
export class PoliticsView {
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
        element.addEventListener("panel-open", () => this.load());
    }

    async load() {
        this.state = await api("GET", "/city/politics");
        this.render();
    }

    async act(url) {
        await this.onAction("POST", url);
        this.state = this.getCity().politics ?? this.state;
        this.render();
    }

    render() {
        if (this.state == null || this.element.classList.contains("hidden")) return;
        const city = this.getCity();
        const content = this.element.querySelector(".politics-content");
        const {influence, majority} = this.state;
        content.replaceChildren(
            el("p", [influence >= majority ? "text-win" : "text-mute"], t("politics.influence", {influence, majority})),
            this.people(city),
            this.laws(city),
        );
    }

    people(city) {
        const grid = el("div", ["person-grid"]);
        for (const politician of this.state.politicians) {
            const card = el("div", ["person-card"]);
            const info = el("div", ["person-info"]);
            const bar = el("div", ["meter"]);
            const fill = el("div", ["meter-fill"]);
            fill.style.width = `${Math.round(politician.favor * 100)}%`;
            fill.classList.toggle("warn", politician.favor < POLITICS.friend);
            bar.append(fill, el("span", [], t("politics.favor", {value: formatNumber(politician.favor * 100)})));
            const actions = el("div", ["flex", "flex-wrap", "gap-2"]);
            for (const action of ["donation", "gift"]) {
                const cost = bribeCost(action, politician);
                const b = button(t(`politics.${action}`, {cost: formatNumber(cost)}), ["outlined", "small"], () =>
                    this.act(`/city/politics/${politician.index}/${action}`),
                );
                b.disabled = cost > city.money;
                actions.appendChild(b);
            }
            actions.appendChild(
                button(t("politics.promise"), ["outlined", "small"], () =>
                    this.act(`/city/politics/${politician.index}/promise`),
                ),
            );
            info.append(
                el("b", [], politician.name),
                el("span", ["text-mute"], t(`politics.party.${politician.party}`)),
                bar,
                el("span", ["text-mute"], t(politician.greed > 0.6 ? "politics.greedy" : "politics.modest")),
                actions,
            );
            card.append(drawPortrait(el("canvas", ["portrait"]), politician.look), info);
            grid.appendChild(card);
        }
        const box = el("div", ["section"]);
        box.append(
            el("h3", ["font-bold"], t("politics.people")),
            el("p", ["text-mute", "hint"], t("politics.hint")),
            grid,
        );
        return box;
    }

    laws(city) {
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("politics.laws")));
        const majority = this.state.influence >= this.state.majority;
        const now = Date.now();
        for (const [key, law] of Object.entries(LAWS)) {
            const row = el("div", ["design-row"]);
            const active = this.state.laws.find((l) => l.law === key);
            row.append(
                el("b", ["grow"], t(`politics.law.${key}.name`)),
                el("span", ["text-mute"], t(`politics.law.${key}.info`)),
            );
            if (active != null) {
                row.appendChild(
                    el(
                        "span",
                        ["text-win"],
                        t("politics.active", {minutes: Math.ceil((active.ends_at - now) / 60000)}),
                    ),
                );
            } else {
                const pass = button(t("politics.pass", {cost: formatNumber(law.cost)}), ["outlined", "small"], () =>
                    this.act(`/city/politics/laws/${key}`),
                );
                pass.disabled = !majority || law.cost > city.money;
                row.appendChild(pass);
            }
            box.appendChild(row);
        }
        return box;
    }
}
