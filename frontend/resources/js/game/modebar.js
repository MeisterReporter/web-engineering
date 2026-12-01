// The bar of a mode that is ended with a check mark or a cross (moving, demolishing): what to do now, the
// keys and gestures as small signs and the buttons. And the same signs for the short hints in the toast,
// and the legend of the colors of a view.

// gestures are pictures, everything else is a key cap
const PICTURES = {click: "mouse", tap: "tap", drag: "drag"};

function icon(name) {
    const image = document.createElement("img");
    image.src = `/img/icons/${name}.png`;
    image.alt = "";
    return image;
}

/**
 * Fills a list with hints, one per pair of a key (or click, tap, drag) and what it does.
 *
 * @param {HTMLElement} list
 * @param {[string, string][]} hints
 */
export function fillKeyHints(list, hints) {
    list.replaceChildren(
        ...hints.map(([key, text]) => {
            const item = document.createElement("li");
            if (PICTURES[key] != null) {
                item.append(icon(PICTURES[key]));
            } else {
                const cap = document.createElement("kbd");
                cap.textContent = key;
                item.append(cap);
            }
            item.append(text);
            return item;
        }),
    );
}

/**
 * The legend of a view: a small colored square (or a ring) per color and what it means.
 *
 * @param {HTMLElement} list
 * @param {{color: string, text: string, ring?: boolean}[]|null} entries - null hides it.
 */
export function fillLegend(list, entries) {
    list.classList.toggle("hidden", entries == null);
    if (entries == null) return;
    list.replaceChildren(
        ...entries.map(({color, text, ring}) => {
            const item = document.createElement("li");
            const swatch = document.createElement("span");
            swatch.className = ring ? "swatch ring" : "swatch";
            swatch.style.background = `var(${color})`;
            item.append(swatch, text);
            return item;
        }),
    );
}

export class ModeBar {
    /**
     * @param {HTMLElement} element
     * @param {Object} handlers
     * @param {() => void} handlers.onRotate
     * @param {() => void} handlers.onConfirm
     * @param {() => void} handlers.onCancel
     */
    constructor(element, {onRotate, onConfirm, onCancel}) {
        this.element = element;
        this.rotate = element.querySelector("#mode-rotate");
        this.confirm = element.querySelector("#mode-confirm");
        this.rotate.addEventListener("click", onRotate);
        this.confirm.addEventListener("click", onConfirm);
        element.querySelector("#mode-cancel").addEventListener("click", onCancel);
    }

    get open() {
        return !this.element.classList.contains("hidden");
    }

    /**
     * @param {{icon: string, title: string, status: string, bad?: boolean, hints: [string, string][],
     *          canConfirm: boolean, canRotate?: boolean}|null} mode - null hides the bar.
     */
    show(mode) {
        this.element.classList.toggle("hidden", mode == null);
        if (mode == null) return;
        this.element.querySelector(".mode-icon").src = `/img/icons/${mode.icon}.png`;
        this.element.querySelector(".mode-title").textContent = mode.title;
        const status = this.element.querySelector(".mode-status");
        status.textContent = mode.status;
        status.classList.toggle("bad", mode.bad === true);
        fillKeyHints(this.element.querySelector(".key-hints"), mode.hints);
        this.confirm.disabled = !mode.canConfirm;
        this.rotate.classList.toggle("hidden", !mode.canRotate);
    }
}
