import {BUILD_CATEGORIES, BUILDINGS} from "@shared/balancing.js";
import {buildCost, unlockConditions, unmetConditions} from "@shared/buildings.js";
import {formatNumber, t} from "../i18n.js";

/**
 * Text for an unlock condition, e.g. "2x Bushaltestelle".
 */
export function conditionText(condition) {
    const params = {...condition, min: formatNumber(condition.min ?? 0)};
    if (condition.type === "building") {
        params.building = t(`buildings.${condition.id}`);
        params.count = condition.count ?? 1;
        if (condition.minLevel > 1) {
            return t("conditions.buildingLevel", {...params, level: condition.minLevel});
        }
    }
    if (condition.type === "capacity") {
        params.category = t(`categories.${condition.category}`);
    }
    return t(`conditions.${condition.type}`, params);
}

/**
 * Bottom build menu, one tab per category with a button for every building.
 */
export class BuildMenu {
    buttons = new Map();
    texts = new Map();
    selected = null;

    /**
     * @param {HTMLElement} pane - The `.tab-pane` of the build menu.
     * @param {(type: string|null) => void} onSelect
     */
    constructor(pane, onSelect) {
        this.onSelect = onSelect;
        // one tooltip for all buttons, the menu scrolls and would cut off normal tooltips
        this.tooltip = document.createElement("div");
        this.tooltip.classList.add("floating-tooltip", "hidden");
        document.body.appendChild(this.tooltip);
        const tabs = pane.querySelector(".tabs");
        const content = pane.querySelector(".content");

        for (const category of BUILD_CATEGORIES) {
            const tab = document.createElement("button");
            tab.classList.add("tab");
            tab.setAttribute("for", "build-" + category);
            tab.textContent = t(`categories.${category}`);
            tabs.appendChild(tab);

            const list = document.createElement("div");
            list.id = "build-" + category;
            list.classList.add("build-list");
            for (const type of Object.keys(BUILDINGS).filter(
                (key) => BUILDINGS[key].category === category && !BUILDINGS[key].fixed,
            )) {
                list.appendChild(this.createButton(type));
            }
            content.appendChild(list);
        }
    }

    createButton(type) {
        const button = document.createElement("button");
        button.classList.add("build-item");
        button.type = "button";
        // the tutorial points at the buttons
        button.dataset.type = type;

        const icon = document.createElement("img");
        icon.src = `/img/icons/${type}.png`;
        icon.alt = t(`buildings.${type}`);
        const label = document.createElement("div");
        label.classList.add("label");
        label.textContent = t(`buildings.${type}`);
        button.append(icon, label);

        button.addEventListener("pointerenter", () => this.showTooltip(type));
        button.addEventListener("pointerleave", () => this.tooltip.classList.add("hidden"));
        button.addEventListener("click", () => {
            if (button.classList.contains("locked")) {
                this.showTooltip(type);
                return;
            }
            this.select(this.selected === type ? null : type);
        });
        this.buttons.set(type, button);
        return button;
    }

    showTooltip(type) {
        const rect = this.buttons.get(type).getBoundingClientRect();
        this.tooltip.textContent = this.texts.get(type) ?? "";
        this.tooltip.classList.remove("hidden");
        const left = Math.min(Math.max(rect.left, 8), innerWidth - this.tooltip.offsetWidth - 8);
        this.tooltip.style.left = `${left}px`;
        this.tooltip.style.top = `${rect.top - this.tooltip.offsetHeight - 12}px`;
    }

    select(type) {
        this.mark(type);
        this.onSelect(type);
    }

    /** Lets go of the selected building without telling anybody, another mode takes over. */
    clear() {
        this.mark(null);
    }

    mark(type) {
        this.selected = type;
        for (const [key, button] of this.buttons) {
            button.classList.toggle("active", key === type);
        }
    }

    /**
     * Updates locked state and tooltips, has to be called whenever the city or the money changes.
     *
     * @param {import("@shared/buildings.js").CityStats} stats
     * @param {number} money
     */
    update(stats, money) {
        for (const [type, button] of this.buttons) {
            const [w, h] = BUILDINGS[type].size;
            const unmet = unmetConditions(unlockConditions(type), stats, money);
            const lines = [
                t(`buildingInfo.${type}`),
                t("object.cost", {cost: formatNumber(buildCost(type))}),
                t("object.size", {w, h}),
            ];
            if (unmet.length > 0) {
                lines.push(t("object.locked"), ...unmet.map((condition) => "- " + conditionText(condition)));
            }
            this.texts.set(type, lines.join("\n"));
            button.classList.toggle("locked", unmet.length > 0);
            button.classList.toggle("expensive", unmet.length === 0 && buildCost(type) > money);
            if (unmet.length > 0 && this.selected === type) {
                this.select(null);
            }
        }
    }
}
