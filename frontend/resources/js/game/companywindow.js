import {POLICY, POLICY_LEVELS} from "@shared/balancing.js";
import {companyPolicy, headquartersLevel} from "@shared/policy.js";
import {defaultColors} from "@shared/vehicles.js";
import {api} from "../api.js";
import {formatNumber, t} from "../i18n.js";
import {drawLogo} from "./vehiclemodel.js";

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
 * The window of the headquarters: the company policy with wages, bans and security, the name of the
 * company and its logo.
 */
export class CompanyWindow {
    designs = [];

    /**
     * @param {HTMLElement} element - The panel.
     * @param {Object} options
     * @param {() => Object} options.getCity
     * @param {() => Object} options.getUser
     * @param {import("./vehiclepreview.js").VehiclePreview} options.preview
     * @param {(method: string, url: string, body?: Object) => Promise} options.onAction
     * @param {(user: Object) => void} options.onUser - Called after the name or the logo changed.
     * @param {(message: string, type?: string) => void} options.toast
     */
    constructor(element, {getCity, getUser, preview, onAction, onUser, toast}) {
        this.element = element;
        this.getCity = getCity;
        this.getUser = getUser;
        this.preview = preview;
        this.onAction = onAction;
        this.onUser = onUser;
        this.toast = toast;
        element.addEventListener("panel-open", () => this.load());

        const form = element.querySelector("form[name=company]");
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            await this.saveUser({company: form.querySelector("input[name=company]").value});
        });
        const editor = element.querySelector(".pixel-editor");
        element.querySelector(".save-logo").addEventListener("click", () => this.saveUser({logo: editor.pixels}));
        element.querySelector(".clear-logo").addEventListener("click", () => editor.setPixels?.(null));
        editor.addEventListener("change", () => this.drawLogoPreview(editor.pixels));
    }

    async load() {
        // the logo is shown on a bus, any bus of the market does
        if (this.designs.length === 0) {
            try {
                this.designs = await api("GET", "/fleet/designs");
            } catch (e) {
                this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
            }
        }
        this.render();
    }

    render() {
        if (this.element.classList.contains("hidden")) return;
        this.element.querySelector(".policy-box").replaceChildren(this.policy(this.getCity()));
        this.renderCompany();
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
        // the headquarters decides what can be changed, a higher level allows more
        const level = headquartersLevel(city.objects);
        const from = (part) => el("p", ["text-mute", "hint"], t("company.from", {level: POLICY_LEVELS[part]}));
        const wage = el("input");
        wage.type = "range";
        wage.min = String(POLICY.wage.min);
        wage.max = String(POLICY.wage.max);
        wage.step = "5";
        wage.value = String(policy.wage);
        const wageLabel = el("span", [], t("policy.wage", {value: policy.wage}));
        wage.addEventListener("input", () => (wageLabel.textContent = t("policy.wage", {value: wage.value})));
        wage.disabled = level < POLICY_LEVELS.wage;
        box.append(wageLabel, wage);
        const bans = el("div", ["flex", "flex-wrap", "gap-2"]);
        const chosen = {...policy.bans};
        for (const ban of POLICY.bans) {
            const chip = button(t(`policy.ban.${ban}`), ["outlined", "small"], () => {
                chosen[ban] = !chosen[ban];
                chip.classList.toggle("active", chosen[ban]);
            });
            chip.classList.toggle("active", chosen[ban]);
            chip.disabled = level < POLICY_LEVELS.bans;
            bans.appendChild(chip);
        }
        box.append(el("span", ["text-mute"], t("policy.bans")), bans);
        if (level < POLICY_LEVELS.bans) box.appendChild(from("bans"));
        let security = policy.security;
        const levels = el("div", ["flex", "flex-wrap", "gap-2"]);
        for (let step = POLICY.security.min; step <= POLICY.security.max; step++) {
            const chip = button(t(`policy.security.${step}`), ["outlined", "small"], () => {
                security = step;
                levels.querySelectorAll("button").forEach((b, i) => b.classList.toggle("active", i === step));
            });
            chip.classList.toggle("active", step === security);
            chip.disabled = level < POLICY_LEVELS.security;
            levels.appendChild(chip);
        }
        box.append(el("span", ["text-mute"], t("policy.securityLabel")), levels);
        if (level < POLICY_LEVELS.security) box.appendChild(from("security"));
        box.appendChild(el("p", ["text-mute", "hint"], t("policy.hint")));
        const save = button(t("policy.save"), ["outlined", "small"]);
        save.type = "submit";
        box.appendChild(save);
        box.addEventListener("submit", async (e) => {
            e.preventDefault();
            await this.onAction("PATCH", "/city/policy", {policy: {wage: Number(wage.value), bans: chosen, security}});
            this.render();
        });
        return box;
    }

    async saveUser(changes) {
        try {
            await api("PATCH", "/me", changes);
            const user = await api("GET", "/me");
            this.onUser(user);
            this.toast(t("fleet.saved"), "success");
        } catch (e) {
            this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
        }
    }

    drawLogoPreview(logo) {
        const bus = this.designs.find((d) => d.type === "bus");
        if (bus == null) return;
        const image = this.element.querySelector(".logo-preview");
        image.src = this.preview.image({design: bus, cars: 1, colors: defaultColors(bus), show_logo: true}, logo);
        drawLogo(this.element.querySelector(".logo-small"), logo);
    }

    renderCompany() {
        const user = this.getUser();
        const input = this.element.querySelector("input[name=company]");
        if (document.activeElement !== input) input.value = user?.company ?? user?.username ?? "";
        const editor = this.element.querySelector(".pixel-editor");
        if (editor.setPixels != null && !this.companyLoaded) {
            editor.setPixels(user?.logo ?? null);
            this.companyLoaded = true;
        }
        this.drawLogoPreview(editor.pixels ?? user?.logo ?? null);
    }
}
