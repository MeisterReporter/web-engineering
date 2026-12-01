import {DRIVES, EVENTS, RESPONSE_MINUTES} from "@shared/balancing.js";
import {cityFacts} from "@shared/events.js";
import {api} from "../api.js";
import {formatNumber, language, t} from "../i18n.js";
import {portraitSrc} from "./dialog.js";
import {sound} from "./sound.js";

const MINUTE = 60 * 1000;
const HISTORY_SIZE = 10;
// icons of the events, the others show the megaphone
const ICONS = {
    riot: "attack",
    clean_mandate: "log",
    ev_subsidy: "log",
    carbon_tax: "log",
    investor: "money",
    growth_investor: "money",
    state_visit: "tourist",
    city_festival: "fans",
    railway_day: "train",
    oil_crisis: "power_plant",
    heatwave: "satisfaction",
    competitor_strike: "commuter",
    tech: "upgrade",
};
// who tells about an event
const SPEAKERS = {
    riot: "rita",
    noise_protest: "rita",
    price_protest: "rita",
    clean_mandate: "mayor",
    ev_subsidy: "ada",
    carbon_tax: "mayor",
    investor: "moneta",
    growth_investor: "moneta",
    state_visit: "mayor",
    city_festival: "mayor",
    railway_day: "kalle",
    oil_crisis: "ada",
    heatwave: "rita",
    competitor_strike: "kalle",
    tech: "ada",
    strike: "kalle",
    accident: "rita",
    praise: "rita",
    complaint: "rita",
    crime_wave: "mayor",
    security_protest: "rita",
    ban_debate: "rita",
    storm: "kalle",
    snow_chaos: "kalle",
    concert: "mayor",
    tourism_fair: "mayor",
    marathon: "mayor",
    power_outage: "ada",
    cyber_attack: "ada",
    lobby_report: "rita",
};
// finished tasks that are still shown
const ENDED_QUESTS = 5;
// effects that change by points instead of a factor
const POINTS = ["satisfaction", "opinion", "morale"];
// a higher value of these is bad for the player
const COSTS = ["upkeep", "energy", "vehiclePrice"];
// quest values that are shares and shown as percent
const SHARES = ["cleanBuses", "satisfaction"];

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function driveName(drive) {
    const type = Object.keys(DRIVES).find((key) => DRIVES[key][drive] != null);
    return t(`drives.${type}.${drive}`);
}

// an event comes again when its task is done or failed
const popupKey = (event) => `${event.id}:${event.quest?.state ?? ""}`;

function hoursLeft(until, now) {
    // one real minute is one game hour
    return Math.max(Math.ceil((until - now) / MINUTE), 0);
}

function eventTexts(event) {
    const params = event.params ?? {};
    if (event.kind === "tech") {
        if (params.fuselage != null) {
            const fuselage = t(`fleet.choice.fuselage.${params.fuselage}`);
            return {
                title: t("events.kinds.techFuselage.title"),
                text: t("events.kinds.techFuselage.text", {fuselage}),
            };
        }
        const values = {drive: t(`drives.${params.type}.${params.drive}`), type: t(`vehicles.${params.type}`)};
        return {title: t("events.kinds.tech.title", values), text: t("events.kinds.tech.text", values)};
    }
    const values = {
        country: params.country != null ? t(`events.countries.${params.country}`) : "",
        name: params.name ?? "",
        law: params.law != null ? t(`politics.law.${params.law}.name`) : "",
    };
    return {title: t(`events.kinds.${event.kind}.title`, values), text: t(`events.kinds.${event.kind}.text`, values)};
}

/**
 * Text of an effect and whether it helps the player.
 *
 * @returns {{text: string, good: boolean}}
 */
export function describeEffect(effect) {
    let label = t(`events.effects.${effect.key}`, {
        energy: effect.energy != null ? t(`energies.${effect.energy}`) : "",
    });
    const limits = [];
    if (effect.type != null) limits.push(t(`vehicles.${effect.type}`));
    if (effect.drives != null) limits.push(effect.drives.map(driveName).join(", "));
    if (effect.ac === false) limits.push(t("events.withoutAc"));
    if (limits.length > 0) label += ` (${limits.join(", ")})`;
    if (POINTS.includes(effect.key)) {
        const sign = effect.value > 0 ? "+" : "−";
        const amount = t("events.points", {sign, value: formatNumber(Math.abs(effect.value) * 100)});
        return {text: `${label}: ${amount}`, good: effect.value > 0};
    }
    const change = effect.value - 1;
    const amount = t("events.percent", {sign: change > 0 ? "+" : "−", value: formatNumber(Math.abs(change) * 100)});
    return {text: `${label}: ${amount}`, good: COSTS.includes(effect.key) ? change < 0 : change > 0};
}

/**
 * What an answer to the newspaper does, line by line: what it costs, a change of the company policy, whether
 * the report is over and the effects it brings for a while. `good` is null for things that are both.
 *
 * @returns {{text: string, good: boolean|null}[]}
 */
export function describeResponse(option) {
    const lines = [];
    if (option.cost > 0) {
        lines.push({text: t("events.consequences.cost", {money: formatNumber(option.cost)}), good: false});
    }
    const {wage, security} = option.policy ?? {};
    if (wage != null) {
        const sign = wage > 0 ? "+" : "−";
        lines.push({text: t("events.consequences.wage", {sign, value: Math.abs(wage)}), good: null});
    }
    if (security != null) {
        lines.push({text: t(`events.consequences.${security > 0 ? "moreSecurity" : "lessSecurity"}`), good: null});
    }
    if (option.endsEvent) lines.push({text: t("events.consequences.ends"), good: true});
    for (const effect of option.effects ?? []) {
        const {text, good} = describeEffect(effect);
        lines.push({text: t("events.consequences.forHours", {effect: text, hours: RESPONSE_MINUTES}), good});
    }
    if (!option.endsEvent) lines.push({text: t("events.consequences.goesOn"), good: null});
    return lines;
}

function questValue(goal, value) {
    return SHARES.includes(goal) ? `${formatNumber(value * 100)} %` : formatNumber(value);
}

/**
 * Popup for new events and the panel with running events, tasks and the past events.
 */
export class EventsView {
    shown = null;
    city = null;
    // the regular status update brings new event objects, so closed popups are remembered by id
    closed = new Set();

    /**
     * @param {Object} elements
     * @param {HTMLElement} elements.popup
     * @param {HTMLElement} elements.panel
     * @param {HTMLElement} elements.badge - Number of running events and open tasks.
     */
    /**
     * @param {Object} elements
     * @param {HTMLElement} elements.popup
     * @param {HTMLElement} elements.panel
     * @param {HTMLElement} elements.badge
     * @param {(method: string, url: string, body?: Object) => Promise} elements.onAction - For the answers to
     *        the newspaper.
     */
    constructor({popup, panel, badge, onAction, quests}) {
        this.onAction = onAction;
        this.quests = quests;
        quests.addEventListener("panel-open", () => this.renderQuests());
        this.popup = popup;
        this.panel = panel;
        this.badge = badge;
        popup.querySelector(".event-ok").addEventListener("click", () => this.close());
        panel.addEventListener("panel-open", () => this.renderPanel());
    }

    /**
     * Has to be called when the events or the rates of the city changed.
     *
     * @param {Object} city - With events, rates, objects, vehicles and lines.
     * @param {boolean} paused - No popups while a test runs.
     */
    update(city, paused = false) {
        this.city = city;
        const now = Date.now();
        const events = city.events ?? [];
        const count = events.filter(
            (e) => (e.starts_at <= now && now < e.ends_at && e.kind !== "tech") || e.quest?.state === "open",
        ).length;
        this.badge.textContent = count;
        this.badge.classList.toggle("hidden", count === 0);
        if (!this.panel.classList.contains("hidden")) this.renderPanel();
        if (!this.quests.classList.contains("hidden")) this.renderQuests();
        if (!paused && this.shown == null) this.showNext();
    }

    showNext() {
        const next = (this.city?.events ?? [])
            .filter((e) => !e.seen && !this.closed.has(popupKey(e)))
            .sort((a, b) => a.id - b.id)[0];
        if (next != null) this.show(next);
    }

    show(event) {
        this.shown = event;
        const {title, text} = eventTexts(event);
        const speaker = SPEAKERS[event.kind];
        this.popup.querySelector(".event-icon").src =
            speaker != null ? portraitSrc(speaker, "talk") : `/img/icons/${ICONS[event.kind] ?? "events"}.png`;
        this.popup.querySelector(".event-speaker").textContent = speaker != null ? t(`characters.${speaker}`) : "";
        this.popup.querySelector(".event-title").textContent = title;
        this.popup.querySelector(".event-text").textContent = text;
        const effects = this.popup.querySelector(".event-effects");
        effects.replaceChildren(...this.effectItems(event, Date.now()));
        const quest = this.popup.querySelector(".event-quest");
        quest.replaceChildren(...this.questItems(event, Date.now()));
        this.showPaper(event);
        this.popup.classList.remove("hidden");
        if (this.popup.querySelector(".event-card").classList.contains("newspaper")) {
            sound.play("paper_rustle");
            sound.play("paper_extra", {volume: 0.8});
        } else {
            const good = effects.querySelectorAll(".text-win").length;
            const bad = effects.querySelectorAll(".text-lose").length;
            sound.play(bad > good ? "event_bad" : good > bad ? "event_good" : "event_alert");
        }
    }

    /**
     * All tasks: the open ones of events and promises first, then the last ones that ended.
     */
    renderQuests() {
        const list = this.quests.querySelector(".quest-list");
        const now = Date.now();
        const withQuest = (this.city?.events ?? []).filter((e) => e.quest != null);
        const open = withQuest.filter((e) => e.quest.state === "open");
        const ended = withQuest.filter((e) => e.quest.state !== "open").slice(0, ENDED_QUESTS);
        list.replaceChildren();
        if (open.length === 0) list.appendChild(el("p", ["text-mute"], t("quests.none")));
        for (const event of [...open, ...ended]) {
            const box = el("div", ["quest-entry"]);
            box.append(el("b", [], eventTexts(event).title), ...this.questItems(event, now));
            list.appendChild(box);
        }
    }

    /**
     * Some events are reports of the newspaper: they look like a page of it, and the player can answer.
     */
    showPaper(event) {
        const entry = EVENTS[event.kind] ?? {};
        const paper = entry.newspaper === true;
        this.popup.querySelector(".event-card").classList.toggle("newspaper", paper);
        const masthead = this.popup.querySelector(".masthead");
        masthead.classList.toggle("hidden", !paper);
        masthead.querySelector(".paper-date").textContent = new Date(event.starts_at).toLocaleDateString(language());
        const answers = this.popup.querySelector(".event-answers");
        answers.replaceChildren();
        const open = paper && event.response == null && entry.responses != null;
        const answered = paper && event.response != null;
        answers.classList.toggle("hidden", !open && !answered);
        this.popup.querySelector(".event-ok").classList.toggle("hidden", open);
        if (answered) {
            const answer = t(`events.responses.${event.response}`);
            answers.appendChild(el("p", ["font-bold"], t("events.answered", {answer})));
        }
        if (!open) return;
        answers.appendChild(el("p", ["font-bold"], t("events.answer")));
        // every answer says what it does, so the choice isn't a guess
        for (const [key, option] of Object.entries(entry.responses)) {
            const button = el("button", ["outlined", "answer"]);
            button.type = "button";
            const consequences = el("ul");
            for (const {text, good} of describeResponse(option)) {
                consequences.appendChild(el("li", good == null ? [] : [good ? "text-win" : "text-lose"], text));
            }
            button.append(el("b", [], t(`events.responses.${key}`)), consequences);
            button.disabled = (option.cost ?? 0) > (this.city?.money ?? 0);
            button.addEventListener("click", async () => {
                await this.onAction("POST", `/city/events/${event.id}/respond`, {response: key});
                this.closed.add(popupKey(event));
                this.popup.classList.add("hidden");
                this.shown = null;
            });
            answers.appendChild(button);
        }
    }

    async close() {
        const event = this.shown;
        this.popup.classList.add("hidden");
        this.shown = null;
        if (event == null) return;
        if (!event.seen && !this.closed.has(popupKey(event))) {
            this.closed.add(popupKey(event));
            try {
                await api("POST", `/city/events/${event.id}/seen`);
            } catch {
                // shown again after the next start, that's fine
            }
        }
        this.update(this.city);
    }

    effectItems(event, now) {
        const items = [];
        const {effects = [], money = 0} = EVENTS[event.kind] ?? {};
        for (const effect of effects) {
            const {text, good} = describeEffect(effect);
            items.push(el("li", [good ? "text-win" : "text-lose"], text));
        }
        if (money !== 0) {
            const sign = money > 0 ? "+" : "−";
            const text = t("events.money", {sign, value: formatNumber(Math.abs(money))});
            items.push(el("li", [money > 0 ? "text-win" : "text-lose"], text));
        }
        if (effects.length > 0 && event.ends_at > now) {
            items.push(el("li", ["text-mute"], t("events.remaining", {hours: hoursLeft(event.ends_at, now)})));
        }
        return items;
    }

    questItems(event, now) {
        const quest = event.quest;
        if (quest == null) return [];
        const box = el("div", ["quest"]);
        const head = el("div", ["flex", "items-center", "gap-2"]);
        const icon = el("img", ["small-icon"]);
        icon.src = "/img/icons/quest.png";
        icon.alt = "";
        head.append(icon, el("b", [], t(`events.goals.${quest.goal}`, {target: questValue(quest.goal, quest.target)})));
        box.appendChild(head);
        if (quest.state === "open") {
            const facts = cityFacts(this.city, this.city.rates);
            box.append(
                el("p", [], t("events.progress", {value: questValue(quest.goal, facts[quest.goal])})),
                el("p", ["text-mute"], t("events.remaining", {hours: hoursLeft(quest.deadline, now)})),
            );
            if (quest.reward > 0) {
                box.appendChild(el("p", ["text-win"], t("events.reward", {money: formatNumber(quest.reward)})));
            }
            if (quest.penalty > 0) {
                box.appendChild(el("p", ["text-lose"], t("events.penalty", {money: formatNumber(quest.penalty)})));
            }
        } else if (quest.state === "done") {
            const text =
                quest.reward > 0 ? t("events.doneReward", {money: formatNumber(quest.reward)}) : t("events.done");
            box.appendChild(el("p", ["text-win", "font-bold"], text));
        } else {
            const text =
                quest.penalty > 0
                    ? t("events.failedPenalty", {money: formatNumber(quest.penalty)})
                    : t("events.failed");
            box.appendChild(el("p", ["text-lose", "font-bold"], text));
        }
        return [box];
    }

    renderPanel() {
        if (this.city == null) return;
        const now = Date.now();
        const events = [...(this.city.events ?? [])].sort((a, b) => b.id - a.id);
        const rates = this.city.rates;
        const air = rates.pollution < 0.2 ? "good" : rates.pollution < 0.5 ? "medium" : "bad";
        const satisfaction =
            rates.satisfaction == null ? t("events.noRiders") : `${formatNumber(rates.satisfaction * 100)} %`;
        this.panel.querySelector(".summary").textContent = t("events.summary", {
            satisfaction,
            air: t(`events.air.${air}`),
        });

        const running = events.filter((e) => e.kind !== "tech" && e.starts_at <= now && now < e.ends_at);
        const quests = events.filter((e) => e.quest?.state === "open");
        const history = events.filter((e) => !running.includes(e) && !quests.includes(e)).slice(0, HISTORY_SIZE);
        this.fillList(".running", running, now, true);
        this.fillList(".quests", quests, now, false);
        this.fillList(".history", history, now, false);
    }

    fillList(selector, events, now, withEffects) {
        const list = this.panel.querySelector(selector);
        list.replaceChildren();
        if (events.length === 0) list.appendChild(el("li", ["text-mute"], t("events.none")));
        for (const event of events) {
            const item = el("li", ["event-item"]);
            const icon = el("img", ["small-icon"]);
            icon.src = `/img/icons/${ICONS[event.kind] ?? "events"}.png`;
            icon.alt = "";
            const head = el("div", ["flex", "items-center", "gap-2"]);
            head.append(icon, el("b", ["grow"], eventTexts(event).title));
            item.appendChild(head);
            // running events show their effects, the task of an event is listed under the tasks
            if (withEffects) {
                const effects = el("ul", ["event-effects"]);
                effects.append(...this.effectItems(event, now));
                item.appendChild(effects);
            } else {
                item.append(...this.questItems(event, now));
            }
            // the whole text again in the popup
            item.addEventListener("click", () => this.show(event));
            list.appendChild(item);
        }
    }
}
