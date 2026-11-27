import {VEHICLES} from "@shared/balancing.js";
import {freeDepotSlots} from "@shared/lines.js";
import {formatNumber, t} from "../i18n.js";

/**
 * Side panel with all lines, their vehicles and the buttons to create a new line.
 */
export class LinesPanel {
    /**
     * @param {HTMLElement} element
     * @param {Object} handlers
     * @param {(type: string) => void} handlers.onStart - Start picking stops for a new line.
     * @param {() => void} handlers.onFinish
     * @param {() => void} handlers.onCancel
     * @param {(method: string, url: string) => void} handlers.onAction
     */
    constructor(element, {onStart, onFinish, onCancel, onAction}) {
        this.element = element;
        this.onAction = onAction;
        element.querySelectorAll(".new-line button").forEach((button) => {
            const type = button.attributes.getNamedItem("vehicle")?.value ?? "bus";
            button.addEventListener("click", () => onStart(type));
        });
        element.querySelector(".finish").addEventListener("click", () => onFinish());
        element.querySelector(".cancel").addEventListener("click", () => onCancel());
        element.querySelector(".close").addEventListener("click", () => element.classList.add("hidden"));
    }

    toggle() {
        this.element.classList.toggle("hidden");
    }

    /**
     * @param {Object} city
     * @param {{type: string, stops: number[]}|null} draft - Line that is currently created.
     */
    update(city, draft) {
        this.element.querySelector(".new-line").classList.toggle("hidden", draft != null);
        const draftElement = this.element.querySelector(".draft");
        draftElement.classList.toggle("hidden", draft == null);
        if (draft != null) {
            draftElement.querySelector(".hint").textContent = t("lines.pickStops", {
                type: t(`vehicles.${draft.type}`),
                count: draft.stops.length,
            });
            this.element.querySelector(".finish").disabled = draft.stops.length < 2;
        }

        const list = this.element.querySelector(".line-list");
        list.replaceChildren();
        if (city.lines.length === 0) {
            const empty = document.createElement("li");
            empty.classList.add("text-mute");
            empty.textContent = t("lines.empty");
            list.appendChild(empty);
        }
        city.lines.forEach((line, index) => {
            const vehicles = city.vehicles.filter((v) => v.line_id === line.id);
            const item = document.createElement("li");
            item.classList.add("line-item", line.type);

            const icon = document.createElement("img");
            icon.src = `/img/icons/${line.type}.png`;
            icon.alt = "";
            const text = document.createElement("div");
            text.classList.add("grow");
            text.textContent = t("lines.line", {number: index + 1, stops: line.stops.length});
            const count = document.createElement("b");
            count.textContent = `${vehicles.length}x`;

            const add = this.button("+", t("lines.buyVehicle", {cost: formatNumber(VEHICLES[line.type].cost)}), () =>
                this.onAction("POST", `/city/lines/${line.id}/vehicles`),
            );
            add.disabled = freeDepotSlots(city.objects, city.vehicles, line.type) <= 0;
            if (add.disabled) add.title = t("errors.no_depot_space");
            const remove = this.button("-", t("lines.sellVehicle"), () =>
                this.onAction("DELETE", `/city/vehicles/${vehicles.at(-1).id}`),
            );
            remove.disabled = vehicles.length === 0;
            const removeLine = this.button("x", t("lines.delete"), () =>
                this.onAction("DELETE", `/city/lines/${line.id}`),
            );

            item.append(icon, text, count, add, remove, removeLine);
            list.appendChild(item);
        });
    }

    button(label, title, onClick) {
        const button = document.createElement("button");
        button.classList.add("outlined", "square");
        button.textContent = label;
        button.title = title;
        button.addEventListener("click", onClick);
        return button;
    }
}
