import {t} from "../i18n.js";
import {sound} from "../game/sound.js";

const HOLD_MS = 900;
const HINT_MS = 1800;
// the bar grows in whole pixel steps like everything else
const STEP = 4;

let hint = null;

/**
 * Small note above the button when it was only clicked.
 */
function showHint(button) {
    hint?.remove();
    hint = document.createElement("div");
    hint.classList.add("hold-hint");
    hint.textContent = t("game.holdHint");
    const rect = button.getBoundingClientRect();
    hint.style.left = `${rect.left + rect.width / 2}px`;
    hint.style.top = `${rect.top}px`;
    document.body.appendChild(hint);
    const shown = hint;
    setTimeout(() => shown.remove(), HINT_MS);
}

/**
 * Button for things that can't be undone like demolishing, upgrading or selling: it has to be held
 * until the bar inside it is full. Letting go before empties the bar again.
 *
 * @param {HTMLButtonElement} button
 * @param {() => void} onConfirm
 * @returns {HTMLButtonElement} The same button.
 */
export function holdToConfirm(button, onConfirm) {
    button.classList.add("hold");
    // the rounded buttons fill their face, the outlined ones themselves
    const face = () => button.querySelector(":scope > span:not(.tooltip-text)") ?? button;
    let frame = null;
    let charging = null;
    let started = 0;
    let width = 0;

    const fill = (progress) => {
        button.style.setProperty("--hold", `${Math.floor((progress * width) / STEP) * STEP}px`);
    };
    const tick = (now) => {
        const progress = Math.min((now - started) / HOLD_MS, 1);
        fill(progress);
        if (progress < 1) {
            frame = requestAnimationFrame(tick);
            return;
        }
        frame = null;
        button.classList.remove("holding");
        fill(0);
        sound.play("ui_confirm");
        onConfirm();
    };
    const start = () => {
        if (button.disabled || frame != null) return;
        started = performance.now();
        width = face().offsetWidth;
        button.classList.add("holding");
        charging = sound.play("ui_hold");
        frame = requestAnimationFrame(tick);
    };
    const stop = (explain) => {
        if (frame == null) return;
        cancelAnimationFrame(frame);
        charging?.stop();
        frame = null;
        button.classList.remove("holding");
        fill(0);
        if (explain) showHint(button);
    };

    button.addEventListener("pointerdown", (e) => {
        if (e.button === 0) start();
    });
    button.addEventListener("pointerup", () => stop(true));
    button.addEventListener("pointerleave", () => stop(false));
    button.addEventListener("pointercancel", () => stop(false));
    // on touch screens a long press would open the menu of the browser
    button.addEventListener("contextmenu", (e) => e.preventDefault());
    button.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
            e.preventDefault();
            start();
        }
    });
    button.addEventListener("keyup", (e) => {
        if (e.key === "Enter" || e.key === " ") stop(true);
    });
    return button;
}
