import {BUILDINGS, DEMOLISH_REFUND} from "@shared/balancing.js";
import {buildingStats, unlockConditions, unmetConditions, upgradeCost} from "@shared/buildings.js";
import {isSupplied} from "@shared/supply.js";
import {formatNumber, t} from "../i18n.js";
import {conditionText} from "./buildmenu.js";

/**
 * Side panel with the values of the selected object and the upgrade / demolish buttons.
 */
export class ObjectPanel {
    object = null;

    constructor(element, {onUpgrade, onDemolish, onClose}) {
        this.element = element;
        element.querySelector(".upgrade").addEventListener("click", () => onUpgrade(this.object));
        element.querySelector(".demolish").addEventListener("click", () => onDemolish(this.object));
        element.querySelector(".close").addEventListener("click", () => onClose());
    }

    show(object, city, stats) {
        this.object = object;
        if (object == null) {
            this.element.classList.add("hidden");
            return;
        }
        this.element.classList.remove("hidden");

        const building = BUILDINGS[object.type];
        const values = buildingStats(object.type, object.level);
        this.element.querySelector("img.icon").src = `/img/icons/${object.type}.png`;
        this.element.querySelector(".name").textContent = t(`buildings.${object.type}`);
        this.element.querySelector(".level").textContent = t("object.level", {
            level: object.level,
            max: building.maxLevel,
        });

        const rows = [];
        if (building.capacity) rows.push(["capacity", formatNumber(values.capacity)]);
        if (building.fun) rows.push(["fun", formatNumber(values.fun * 100) + " %"]);
        if (building.health) rows.push(["health", formatNumber(values.health)]);
        if (building.vehicles) rows.push(["vehicles", formatNumber(values.vehicles)]);
        if (building.income) {
            rows.push(["income", t("object.perMinute", {value: formatNumber(values.income, 1)})]);
        }
        rows.push(["upkeep", t("object.perMinute", {value: formatNumber(values.upkeep, 1)})]);
        const list = this.element.querySelector(".values");
        list.replaceChildren(
            ...rows.map(([key, value]) => {
                const row = document.createElement("li");
                row.textContent = `${t("object." + key)}: ${value}`;
                return row;
            }),
        );

        const warning = this.element.querySelector(".warning");
        warning.textContent = isSupplied(city.objects, object) ? "" : t("object.unsupplied");

        const upgrade = this.element.querySelector(".upgrade");
        const canLevel = object.level < building.maxLevel;
        upgrade.classList.toggle("hidden", !canLevel);
        if (canLevel) {
            const cost = upgradeCost(object.type, object.level);
            const unmet = unmetConditions(unlockConditions(object.type, object.level + 1), stats, city.money);
            upgrade.querySelector("span:not(.tooltip-text)").textContent = t("object.upgrade", {
                cost: formatNumber(cost),
            });
            upgrade.disabled = unmet.length > 0 || cost > city.money;
            upgrade.querySelector(".tooltip-text").textContent =
                unmet.length > 0 ? [t("object.locked"), ...unmet.map((c) => "- " + conditionText(c))].join("\n") : "";
            upgrade.classList.toggle("tooltip", unmet.length > 0);
        }
        this.element.querySelector(".demolish span").textContent = t("object.demolish", {
            refund: formatNumber(object.spent * DEMOLISH_REFUND),
        });
    }
}
