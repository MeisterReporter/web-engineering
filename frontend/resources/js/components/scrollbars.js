/**
 * Pixel scrollbars for browsers that can't style their own (Firefox only knows colors and width).
 * The native bar of a scroll area is hidden and a bar made of elements lies over its edge: track, thumb
 * and arrows like the ::-webkit-scrollbar style in style.css. Scrolling itself stays native, so wheel,
 * touch and keyboard work as before.
 */

// scroll areas of the pages, more can be added to the list
const SCROLLERS = [
    ".side-panel",
    ".event-card",
    "#build-menu .content",
    ".classic-timetable",
    ".workshop-side .side-content",
];
const SIZE = 16;
const MIN_THUMB = 16;
const ARROW_STEP = 40;
const REPEAT_DELAY = 300;
const REPEAT_MS = 50;

function el(classes) {
    const element = document.createElement("div");
    element.classList.add(...classes);
    return element;
}

/**
 * z-index the bar needs to lie above its scroll area. The bar hangs in the body, so the outermost parent
 * with a z-index counts, e.g. the window around a timetable.
 */
function layerOf(element) {
    let layer = 0;
    for (let node = element; node != null && node !== document.body; node = node.parentElement) {
        const z = Number.parseInt(getComputedStyle(node).zIndex, 10);
        if (!Number.isNaN(z)) layer = z;
    }
    return layer + 1;
}

/**
 * The part of the screen where an element can be seen: its scrolling parents cut it off.
 */
function visibleArea(element) {
    let area = {left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity};
    for (let node = element.parentElement; node != null && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.overflowX === "visible" && style.overflowY === "visible") continue;
        const rect = node.getBoundingClientRect();
        const left = rect.left + node.clientLeft;
        const top = rect.top + node.clientTop;
        area = {
            left: Math.max(area.left, left),
            top: Math.max(area.top, top),
            right: Math.min(area.right, left + node.clientWidth),
            bottom: Math.min(area.bottom, top + node.clientHeight),
        };
    }
    return area;
}

/**
 * One bar (vertical or horizontal) of a scroll area.
 */
class Bar {
    constructor(scroller, vertical) {
        this.scroller = scroller;
        this.vertical = vertical;
        this.element = el(["pixel-scrollbar", vertical ? "vertical" : "horizontal", "hidden"]);
        this.element.setAttribute("aria-hidden", "true");
        this.back = el(["pixel-scrollbar-arrow", vertical ? "up" : "left"]);
        this.track = el(["pixel-scrollbar-track"]);
        this.thumb = el(["pixel-scrollbar-thumb"]);
        this.forward = el(["pixel-scrollbar-arrow", vertical ? "down" : "right"]);
        this.track.appendChild(this.thumb);
        this.element.append(this.back, this.track, this.forward);
        document.body.appendChild(this.element);

        this.holdArrow(this.back, -ARROW_STEP);
        this.holdArrow(this.forward, ARROW_STEP);
        this.thumb.addEventListener("pointerdown", (e) => this.drag(e));
        this.track.addEventListener("pointerdown", (e) => {
            if (e.target !== this.track) return;
            // a page towards the click
            const rect = this.thumb.getBoundingClientRect();
            const before = this.vertical ? e.clientY < rect.top : e.clientX < rect.left;
            this.scrollBy((before ? -1 : 1) * this.page());
        });
        this.element.addEventListener(
            "wheel",
            (e) => {
                e.preventDefault();
                this.scrollBy(e.deltaY || e.deltaX);
            },
            {passive: false},
        );
    }

    page() {
        return this.vertical ? this.scroller.clientHeight : this.scroller.clientWidth;
    }

    scrollBy(delta) {
        if (this.vertical) this.scroller.scrollTop += delta;
        else this.scroller.scrollLeft += delta;
    }

    holdArrow(arrow, step) {
        let delay = null;
        let repeat = null;
        const stop = () => {
            clearTimeout(delay);
            clearInterval(repeat);
        };
        arrow.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            this.scrollBy(step);
            delay = setTimeout(() => {
                repeat = setInterval(() => this.scrollBy(step), REPEAT_MS);
            }, REPEAT_DELAY);
        });
        arrow.addEventListener("pointerup", stop);
        arrow.addEventListener("pointerleave", stop);
    }

    drag(event) {
        event.preventDefault();
        this.thumb.setPointerCapture(event.pointerId);
        this.thumb.classList.add("active");
        const start = this.vertical ? event.clientY : event.clientX;
        const startScroll = this.vertical ? this.scroller.scrollTop : this.scroller.scrollLeft;
        const move = (e) => {
            const delta = (this.vertical ? e.clientY : e.clientX) - start;
            const scroll = startScroll + delta * this.ratio;
            if (this.vertical) this.scroller.scrollTop = scroll;
            else this.scroller.scrollLeft = scroll;
        };
        const end = () => {
            this.thumb.classList.remove("active");
            this.thumb.removeEventListener("pointermove", move);
            this.thumb.removeEventListener("pointerup", end);
            this.thumb.removeEventListener("pointercancel", end);
        };
        this.thumb.addEventListener("pointermove", move);
        this.thumb.addEventListener("pointerup", end);
        this.thumb.addEventListener("pointercancel", end);
    }

    /**
     * Puts the bar on the inner edge of the scroll area and the thumb where the content is.
     *
     * @param {DOMRect} rect - Position of the scroll area.
     * @param {boolean} both - The other bar is there too, the corner stays free.
     * @param {Object} area - Where the scroll area can be seen, see visibleArea.
     */
    update(rect, both, area) {
        const s = this.scroller;
        const size = this.vertical ? s.scrollHeight : s.scrollWidth;
        const visible = this.vertical ? s.clientHeight : s.clientWidth;
        const shown = rect.width > 0 && size > visible + 1;
        this.element.classList.toggle("hidden", !shown);
        if (!shown) return;

        const left = rect.left + s.clientLeft;
        const top = rect.top + s.clientTop;
        const length = (this.vertical ? s.clientHeight : s.clientWidth) - (both ? SIZE : 0);
        const x = this.vertical ? left + s.clientWidth - SIZE : left;
        const y = this.vertical ? top : top + s.clientHeight - SIZE;
        const width = this.vertical ? SIZE : length;
        const height = this.vertical ? length : SIZE;
        // cut off where a scrolling parent hides the area
        const clip = [
            Math.max(area.top - y, 0),
            Math.max(x + width - area.right, 0),
            Math.max(y + height - area.bottom, 0),
            Math.max(area.left - x, 0),
        ];
        Object.assign(this.element.style, {
            left: `${x}px`,
            top: `${y}px`,
            width: `${width}px`,
            height: `${height}px`,
            zIndex: String(layerOf(s)),
            clipPath: clip.some((c) => c > 0) ? `inset(${clip.map((c) => `${c}px`).join(" ")})` : "",
        });
        const trackLength = length - 2 * SIZE;
        const thumb = Math.max(Math.round((trackLength * visible) / size), MIN_THUMB);
        const scroll = this.vertical ? s.scrollTop : s.scrollLeft;
        const free = Math.max(trackLength - thumb, 1);
        this.ratio = (size - visible) / free;
        const offset = Math.round((scroll / (size - visible)) * free);
        Object.assign(this.thumb.style, {
            [this.vertical ? "height" : "width"]: `${thumb}px`,
            transform: this.vertical ? `translateY(${offset}px)` : `translateX(${offset}px)`,
        });
    }

    remove() {
        this.element.remove();
    }
}

/**
 * Both bars of one scroll area and what keeps them in place.
 */
class PixelScrollbar {
    frame = null;

    constructor(scroller) {
        this.scroller = scroller;
        scroller.classList.add("pixel-scroll");
        const style = getComputedStyle(scroller);
        this.bars = [];
        if (["auto", "scroll"].includes(style.overflowY)) this.bars.push(new Bar(scroller, true));
        if (["auto", "scroll"].includes(style.overflowX)) this.bars.push(new Bar(scroller, false));
        this.schedule = () => {
            if (this.frame == null) this.frame = requestAnimationFrame(() => this.update());
        };
        scroller.addEventListener("scroll", this.schedule, {passive: true});
        // size, content and visibility of the area change while playing
        this.resize = new ResizeObserver(this.schedule);
        this.resize.observe(scroller);
        this.content = new MutationObserver(this.schedule);
        this.content.observe(scroller, {childList: true, subtree: true, characterData: true});
        this.update();
    }

    update() {
        this.frame = null;
        if (!this.scroller.isConnected) {
            this.remove();
            return;
        }
        const rect = this.scroller.getBoundingClientRect();
        const style = getComputedStyle(this.scroller);
        const hidden = rect.width === 0 || style.visibility === "hidden";
        const overflowing = this.bars.filter(
            (bar) =>
                !hidden &&
                (bar.vertical
                    ? this.scroller.scrollHeight > this.scroller.clientHeight + 1
                    : this.scroller.scrollWidth > this.scroller.clientWidth + 1),
        );
        // a real bar would take this room: the close button of a panel moves next to it, the content
        // gets room below a bar at the bottom
        this.scroller.classList.toggle(
            "has-scrollbar-y",
            overflowing.some((bar) => bar.vertical),
        );
        this.scroller.classList.toggle(
            "has-scrollbar-x",
            overflowing.some((bar) => !bar.vertical),
        );
        const area = visibleArea(this.scroller);
        for (const bar of this.bars) bar.update(hidden ? new DOMRect() : rect, overflowing.length === 2, area);
    }

    remove() {
        this.resize.disconnect();
        this.content.disconnect();
        this.bars.forEach((bar) => bar.remove());
        scrollbars.delete(this.scroller);
    }
}

const scrollbars = new Map();

function attachAll(root = document) {
    for (const scroller of root.querySelectorAll(SCROLLERS.join(","))) {
        if (!scrollbars.has(scroller)) scrollbars.set(scroller, new PixelScrollbar(scroller));
    }
}

function updateAll() {
    for (const scrollbar of scrollbars.values()) scrollbar.schedule();
}

/**
 * Gives the scroll areas pixel scrollbars, but only where the browser can't style its own.
 *
 * @param {boolean} [force] - Also in browsers with ::-webkit-scrollbar, to try it out.
 */
export function initPixelScrollbars(force = false) {
    if (!force && CSS.supports("selector(::-webkit-scrollbar)")) return;
    attachAll();
    // the bars themselves change their style all the time, that must not start the next update
    const ours = (record) => record.target.closest?.(".pixel-scrollbar") != null;
    // scroll areas that are created later, e.g. the timetables
    new MutationObserver((records) => {
        const added = records.some((r) => !ours(r) && [...r.addedNodes].some((n) => n.nodeType === Node.ELEMENT_NODE));
        if (added) attachAll();
    }).observe(document.body, {childList: true, subtree: true});
    // the areas move with the page and the window, the panels open and close with a class
    addEventListener("resize", updateAll);
    addEventListener("scroll", updateAll, {capture: true, passive: true});
    new MutationObserver((records) => {
        if (records.some((record) => !ours(record))) updateAll();
    }).observe(document.body, {attributes: true, attributeFilter: ["class", "style"], subtree: true});
}
