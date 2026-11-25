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
    selected = null;

    /**
     * @param {HTMLElement} pane - The `.tab-pane` of the build menu.
     * @param {(type: string|null) => void} onSelect
     */
    constructor(pane, onSelect) {
        this.onSelect = onSelect;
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
            for (const type of Object.keys(BUILDINGS).filter((key) => BUILDINGS[key].category === category)) {
                list.appendChild(this.createButton(type));
            }
            content.appendChild(list);
        }
    }

    createButton(type) {
        const button = document.createElement("button");
        button.classList.add("build-item", "tooltip", "top");
        button.type = "button";

        const icon = document.createElement("img");
        icon.src = `/img/icons/${type}.png`;
        icon.alt = t(`buildings.${type}`);
        const label = document.createElement("div");
        label.classList.add("label");
        label.textContent = t(`buildings.${type}`);
        const tooltip = document.createElement("span");
        tooltip.classList.add("tooltip-text");
        button.append(icon, label, tooltip);

        button.addEventListener("click", () => {
            if (button.classList.contains("locked")) return;
            this.select(this.selected === type ? null : type);
        });
        this.buttons.set(type, button);
        return button;
    }

    select(type) {
        this.selected = type;
        for (const [key, button] of this.buttons) {
            button.classList.toggle("active", key === type);
        }
        this.onSelect(type);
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
            const lines = [t("object.cost", {cost: formatNumber(buildCost(type))}), t("object.size", {w, h})];
            if (unmet.length > 0) {
                lines.push(t("object.locked"), ...unmet.map((condition) => "- " + conditionText(condition)));
            }
            button.querySelector(".tooltip-text").textContent = lines.join("\n");
            button.classList.toggle("locked", unmet.length > 0);
            button.classList.toggle("expensive", unmet.length === 0 && buildCost(type) > money);
            if (unmet.length > 0 && this.selected === type) {
                this.select(null);
            }
        }
    }
}
