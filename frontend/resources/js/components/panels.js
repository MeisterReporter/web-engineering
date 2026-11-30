import {CSSComponent} from "./base.js";

/**
 * Panel that can be opened and closed. Buttons with the class `panel-toggle` and a `for` attribute
 * open it, the `.close` button inside closes it. Panels with the same `group` attribute close each other.
 * Opening dispatches a `panel-open` event on the panel, so the content can be loaded then.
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
        document.querySelectorAll(`.panel-toggle[for="${domElement.id}"]`).forEach((button) => {
            button.addEventListener("click", () => SidePanel.toggle(domElement));
        });
    }

    /**
     * Opens the panel and closes the other panels of its group.
     *
     * @param {HTMLElement} panel
     */
    static open(panel) {
        const group = panel.attributes.getNamedItem("group")?.value ?? null;
        if (group != null) {
            document.querySelectorAll(`.side-panel[group="${group}"]`).forEach((other) => {
                if (other !== panel) SidePanel.close(other);
            });
        }
        panel.classList.remove("hidden");
        panel.dispatchEvent(new CustomEvent("panel-open"));
    }

    static close(panel) {
        if (panel.classList.contains("hidden")) return;
        panel.classList.add("hidden");
        panel.dispatchEvent(new CustomEvent("panel-close"));
    }

    static toggle(panel) {
        if (panel.classList.contains("hidden")) {
            SidePanel.open(panel);
        } else {
            SidePanel.close(panel);
        }
    }
}
