import {BUILDINGS, POLICY} from "@shared/balancing.js";
import {companyPolicy} from "@shared/policy.js";
import {ROLES} from "@shared/staff.js";
import {api} from "../api.js";
import {formatNumber, t} from "../i18n.js";
import {holdToConfirm} from "../components/holdbutton.js";
import {drawPortrait} from "./portrait.js";

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function button(label, classes, onClick = null) {
    const b = el("button", classes, label);
    b.type = "button";
    if (onClick != null) b.addEventListener("click", onClick);
    return b;
}

/**
 * The staff window: who is needed and who works, and the job board with the applicants.
 */
export class StaffView {
    role = null;

    /**
     * @param {HTMLElement} element - The panel.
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
        this.state = await api("GET", "/city/staff");
        this.render();
    }

    async act(method, url, body) {
        await this.onAction(method, url, body);
        this.state = this.getCity().staffState ?? this.state;
        this.render();
    }

    render() {
        if (this.state == null || this.element.classList.contains("hidden")) return;
        const city = this.getCity();
        const content = this.element.querySelector(".staff-content");
        content.replaceChildren(this.policy(city), this.needs(city), this.team(city), this.board(city));
    }

    /**
     * The company policy: wages, bans and security, with the mood of the staff and the public opinion.
     */
    policy(city) {
        const box = el("form", ["section", "policy"]);
        box.appendChild(el("h3", ["font-bold"], t("policy.title")));
        const mood = city.rates.public ?? {opinion: 0.5, morale: 0.6};
        for (const key of ["morale", "opinion"]) {
            const bar = el("div", ["meter"]);
            const fill = el("div", ["meter-fill"]);
            fill.style.width = `${Math.round(mood[key] * 100)}%`;
            fill.classList.toggle("warn", mood[key] < 0.4);
            bar.append(fill, el("span", [], t(`policy.${key}`, {value: formatNumber(mood[key] * 100)})));
            box.appendChild(bar);
        }
        const policy = companyPolicy(city.policy);
        const wage = el("input");
        wage.type = "range";
        wage.min = String(POLICY.wage.min);
        wage.max = String(POLICY.wage.max);
        wage.step = "5";
        wage.value = String(policy.wage);
        const wageLabel = el("span", [], t("policy.wage", {value: policy.wage}));
        wage.addEventListener("input", () => (wageLabel.textContent = t("policy.wage", {value: wage.value})));
        box.append(wageLabel, wage);
        const bans = el("div", ["flex", "flex-wrap", "gap-2"]);
        const chosen = {...policy.bans};
        for (const ban of POLICY.bans) {
            const chip = button(t(`policy.ban.${ban}`), ["outlined", "small"], () => {
                chosen[ban] = !chosen[ban];
                chip.classList.toggle("active", chosen[ban]);
            });
            chip.classList.toggle("active", chosen[ban]);
            bans.appendChild(chip);
        }
        box.append(el("span", ["text-mute"], t("policy.bans")), bans);
        let security = policy.security;
        const levels = el("div", ["flex", "flex-wrap", "gap-2"]);
        for (let level = POLICY.security.min; level <= POLICY.security.max; level++) {
            const chip = button(t(`policy.security.${level}`), ["outlined", "small"], () => {
                security = level;
                levels.querySelectorAll("button").forEach((b, i) => b.classList.toggle("active", i === level));
            });
            chip.classList.toggle("active", level === security);
            levels.appendChild(chip);
        }
        box.append(
            el("span", ["text-mute"], t("policy.securityLabel")),
            levels,
            el("p", ["text-mute", "hint"], t("policy.hint")),
        );
        const save = button(t("policy.save"), ["outlined", "small"]);
        save.type = "submit";
        box.appendChild(save);
        box.addEventListener("submit", (e) => {
            e.preventDefault();
            this.act("PATCH", "/city/policy", {policy: {wage: Number(wage.value), bans: chosen, security}});
        });
        return box;
    }

    /** Needed and hired people per job, and how many vehicles stand without a crew. */
    needs(city) {
        const summary = city.rates.staff;
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("staff.needs")));
        if (summary == null) return box;
        const list = el("ul", ["stats"]);
        for (const role of Object.keys(ROLES)) {
            const need = ROLES[role].hotel
                ? Object.values(summary.hotels).reduce((sum, hotel) => sum + (hotel[role] ?? 0), 0)
                : (summary.need[role] ?? 0);
            const have = summary.have[role] ?? 0;
            if (need === 0 && have === 0) continue;
            list.appendChild(
                el(
                    "li",
                    [have < need ? "text-lose" : "text-win"],
                    t("staff.needLine", {role: t(`staff.role.${role}`), have, need}),
                ),
            );
        }
        box.appendChild(list);
        if (summary.standing > 0)
            box.appendChild(el("p", ["text-lose"], t("staff.standing", {count: summary.standing})));
        box.appendChild(el("p", ["text-mute"], t("staff.wages", {wages: formatNumber(summary.wages, 1)})));
        return box;
    }

    card(person, actions) {
        const card = el("div", ["person-card"]);
        const portrait = drawPortrait(el("canvas", ["portrait"]), person.look);
        const skills = el("div", ["skills"]);
        for (const [skill, value] of Object.entries(person.skills)) {
            const bar = el("div", ["meter"]);
            const fill = el("div", ["meter-fill"]);
            fill.style.width = `${Math.round(value * 100)}%`;
            fill.classList.toggle("warn", value < 0.4);
            bar.append(fill, el("span", [], t(`staff.skill.${skill}`)));
            skills.appendChild(bar);
        }
        const info = el("div", ["person-info"]);
        info.append(
            el("b", [], person.name),
            el("span", ["text-mute"], t(`staff.role.${person.role}`)),
            skills,
            el("span", ["text-bus"], t("staff.wage", {wage: formatNumber(person.wage, 2)})),
            ...actions,
        );
        card.append(portrait, info);
        return card;
    }

    /** Everybody who works for the company, by job. */
    team(city) {
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("staff.team", {count: this.state.staff.length})));
        const grid = el("div", ["person-grid"]);
        for (const person of this.state.staff) {
            const actions = [];
            if (person.place_id != null) {
                const place = city.objects.find((o) => o.id === person.place_id);
                actions.push(el("span", ["text-mute"], place == null ? "" : t(`buildings.${place.type}`)));
            }
            actions.push(
                holdToConfirm(button(t("staff.fire"), ["outlined", "small", "danger"]), () =>
                    this.act("DELETE", `/city/staff/${person.id}`),
                ),
            );
            grid.appendChild(this.card(person, actions));
        }
        box.appendChild(grid);
        return box;
    }

    /** The applicants, filtered by job. Hotel staff is hired for one of the hotels. */
    board(city) {
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("staff.board")));
        const filters = el("div", ["flex", "flex-wrap", "gap-2"]);
        for (const role of [null, ...Object.keys(ROLES)]) {
            const chip = button(
                role == null ? t("staff.allRoles") : t(`staff.role.${role}`),
                ["outlined", "small"],
                () => {
                    this.role = role;
                    this.render();
                },
            );
            chip.classList.toggle("active", this.role === role);
            filters.appendChild(chip);
        }
        const renew = button(t("staff.renew", {cost: formatNumber(this.state.boardCost)}), ["outlined", "small"], () =>
            this.act("POST", "/city/staff/applicants"),
        );
        renew.disabled = city.money < this.state.boardCost;
        box.append(filters, renew);
        const hotels = city.objects.filter(
            (o) => BUILDINGS[o.type].category === "destination" && o.type.startsWith("hotel"),
        );
        const grid = el("div", ["person-grid"]);
        for (const person of this.state.applicants.filter((a) => this.role == null || a.role === this.role)) {
            const actions = [];
            let select = null;
            if (ROLES[person.role].hotel) {
                select = el("select", ["small"]);
                for (const hotel of hotels) {
                    const option = el("option", [], `${t(`buildings.${hotel.type}`)} (${hotel.x}, ${hotel.y})`);
                    option.value = hotel.id;
                    select.appendChild(option);
                }
                actions.push(select);
            }
            const hire = button(t("staff.hire"), ["outlined", "small"], () =>
                this.act("POST", "/city/staff/hire", {
                    key: person.key,
                    place: select == null ? null : Number(select.value),
                }),
            );
            hire.disabled = select != null && hotels.length === 0;
            actions.push(hire);
            grid.appendChild(this.card(person, actions));
        }
        box.appendChild(grid);
        return box;
    }
}
