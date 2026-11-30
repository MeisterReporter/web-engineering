import {CSSComponent} from "./base.js";

/**
 * Panel that can be opened and closed. Buttons with the class `panel-toggle` and a `for` attribute
 * open it, the `.close` button inside closes it. Only one panel is open at a time, opening one closes
 * the others. Opening dispatches a `panel-open` event on the panel, so the content can be loaded then.
 */
export class SidePanel extends CSSComponent {
    constructor() {
        super("side-panel");
    }

    modifyElement(domElement) {
        // called again on every resize, the listeners are only needed once
        if (domElement.dataset.panelReady != null) return;
        domElement.dataset.panelReady = "";

        domElement.querySelector(":scope > .close")?.addEventListener("click", () => SidePanel.close(domElement));
        if (domElement.id === "") return;
        const toggles = document.querySelectorAll(`.panel-toggle[for="${domElement.id}"]`);
        toggles.forEach((button) => {
            button.addEventListener("click", () => SidePanel.toggle(domElement));
        });
        // the button of the open panel is marked, also when the panel was opened from somewhere else
        const mark = () => {
            const open = !domElement.classList.contains("hidden");
            toggles.forEach((button) => button.classList.toggle("active", open));
        };
        new MutationObserver(mark).observe(domElement, {attributes: true, attributeFilter: ["class"]});
        mark();
    }

    /**
     * Opens the panel and closes all others.
     *
     * @param {HTMLElement} panel
     */
    static open(panel) {
        document.querySelectorAll(".side-panel").forEach((other) => {
            if (other !== panel) SidePanel.close(other);
        });
        panel.classList.remove("hidden");
        panel.dispatchEvent(new CustomEvent("panel-open", {bubbles: true}));
    }

    static close(panel) {
        if (panel.classList.contains("hidden")) return;
        panel.classList.add("hidden");
        panel.dispatchEvent(new CustomEvent("panel-close", {bubbles: true}));
    }

    static toggle(panel) {
        if (panel.classList.contains("hidden")) {
            SidePanel.open(panel);
        } else {
            SidePanel.close(panel);
        }
    }
}
