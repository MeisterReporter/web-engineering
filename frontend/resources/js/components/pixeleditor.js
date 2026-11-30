import {CSSComponent} from "./base.js";

/**
 * Small pixel editor: a grid that can be painted with a palette. The palette comes from css variables
 * named `<palette>-0`, `<palette>-1`, ... The value is a string with one hex digit per pixel, "." is empty.
 * Changes dispatch a "change" event, `element.pixels` holds the current value.
 *
 * Attributes: size (default 16), scale (px per pixel, default 16), palette (default --color-logo).
 */
export class PixelEditor extends CSSComponent {
    constructor() {
        super("pixel-editor");
    }

    modifyElement(domElement) {
        // called again on resize, the editor only has to be built once
        if (domElement.dataset.editorReady != null) return;
        domElement.dataset.editorReady = "";

        const SIZE = 16;
        const SCALE = 16;
        const PALETTE = "--color-logo";

        const size = Number(domElement.attributes.getNamedItem("size")?.value ?? SIZE);
        const scale = Number(domElement.attributes.getNamedItem("scale")?.value ?? SCALE);
        const paletteName = domElement.attributes.getNamedItem("palette")?.value ?? PALETTE;

        const style = getComputedStyle(document.documentElement);
        const palette = [];
        for (let i = 0; i < 16; i++) {
            const color = style.getPropertyValue(`${paletteName}-${i}`).trim();
            if (color.length === 0) break;
            palette.push(color);
        }
        if (palette.length === 0) {
            console.warn("PixelEditor: no colors found for " + paletteName);
            return;
        }

        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        canvas.style.width = `${size * scale}px`;
        canvas.style.height = `${size * scale}px`;
        canvas.classList.add("pixel-canvas");
        const context = canvas.getContext("2d");

        const swatches = document.createElement("div");
        swatches.classList.add("pixel-palette");
        let current = "0";
        const choose = (value, swatch) => {
            current = value;
            swatches.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
            swatch.classList.add("active");
        };
        [...palette, null].forEach((color, index) => {
            const swatch = document.createElement("button");
            swatch.type = "button";
            swatch.classList.add("swatch");
            if (color == null) {
                swatch.classList.add("eraser");
            } else {
                swatch.style.background = color;
            }
            const value = color == null ? "." : index.toString(16);
            swatch.addEventListener("click", () => choose(value, swatch));
            swatches.appendChild(swatch);
        });
        swatches.firstChild.classList.add("active");

        const draw = () => {
            context.clearRect(0, 0, size, size);
            for (let i = 0; i < size * size; i++) {
                const pixel = domElement.pixels[i];
                if (pixel === ".") continue;
                context.fillStyle = palette[parseInt(pixel, 16)];
                context.fillRect(i % size, Math.floor(i / size), 1, 1);
            }
        };
        domElement.pixels = ".".repeat(size * size);
        domElement.setPixels = (pixels) => {
            domElement.pixels = pixels ?? ".".repeat(size * size);
            draw();
        };

        let last = null;
        const cellAt = (e) => {
            const rect = canvas.getBoundingClientRect();
            return {
                x: Math.floor(((e.clientX - rect.left) / rect.width) * size),
                y: Math.floor(((e.clientY - rect.top) / rect.height) * size),
            };
        };
        const set = (x, y) => {
            if (x < 0 || y < 0 || x >= size || y >= size) return;
            const i = y * size + x;
            domElement.pixels = domElement.pixels.slice(0, i) + current + domElement.pixels.slice(i + 1);
        };
        // pointer events come in steps, so the cells between two events are filled too
        const paint = (e) => {
            const cell = cellAt(e);
            const from = last ?? cell;
            const steps = Math.max(Math.abs(cell.x - from.x), Math.abs(cell.y - from.y), 1);
            for (let s = 0; s <= steps; s++) {
                set(
                    Math.round(from.x + ((cell.x - from.x) * s) / steps),
                    Math.round(from.y + ((cell.y - from.y) * s) / steps),
                );
            }
            last = cell;
            draw();
            domElement.dispatchEvent(new Event("change"));
        };
        canvas.addEventListener("pointerdown", (e) => {
            last = null;
            canvas.setPointerCapture(e.pointerId);
            paint(e);
        });
        canvas.addEventListener("pointermove", (e) => {
            if (last != null) paint(e);
        });
        canvas.addEventListener("pointerup", () => {
            last = null;
        });

        domElement.append(canvas, swatches);
        draw();
    }
}
