import {t} from "../i18n.js";
import {sound} from "./sound.js";

const LETTER_MS = 22;
const MOUTH_MS = 110;
const BLINK_EVERY_MS = 3200;
const BLINK_MS = 140;
const CHECK_MS = 400;
// a syllable of the voice every this many letters
const SYLLABLE = 3;

/**
 * Picture of a character, it talks while the text appears and blinks now and then.
 */
export function portraitSrc(character, frame = "idle") {
    return `/img/characters/${character}_${frame}.png`;
}

/**
 * Window in which the characters talk to the player. One text after another: the player clicks on,
 * or the text waits until the player has done something in the game.
 */
export class Dialog {
    timers = [];
    targets = [];

    /**
     * @param {HTMLElement} element
     */
    constructor(element) {
        this.element = element;
        this.portrait = element.querySelector(".portrait");
        this.next = element.querySelector(".next");
        this.skip = element.querySelector(".skip");
        this.next.addEventListener("click", () => this.finish?.("next"));
        this.skip.addEventListener("click", () => this.finish?.("skip"));
        this.blinker = setInterval(() => this.blink(), BLINK_EVERY_MS);
    }

    get open() {
        return !this.element.classList.contains("hidden");
    }

    /**
     * Shows one text of a character.
     *
     * @param {Object} line
     * @param {string} line.character - mayor, kalle, ada, rita, moneta, kungel or spin.
     * @param {string} line.text
     * @param {string} [line.target] - CSS selector of what the text is about, it is highlighted.
     * @param {() => boolean} [line.until] - Waits until this is true instead of a click on "next".
     * @param {boolean} [line.skippable] - Shows the button that ends the whole tutorial.
     * @returns {Promise<"next"|"skip"|"done">}
     */
    say({character, text, target = null, until = null, skippable = true}) {
        this.clear();
        this.character = character;
        this.element.classList.remove("hidden");
        this.element.querySelector(".speaker").textContent = t(`characters.${character}`);
        this.skip.classList.toggle("hidden", !skippable);
        this.next.classList.toggle("hidden", until != null);
        this.element.querySelector(".waiting").classList.toggle("hidden", until == null);
        this.type(text);
        if (target != null) {
            this.targets = [...document.querySelectorAll(target)];
            this.targets.forEach((element) => element.classList.add("tutorial-target"));
        }
        return new Promise((resolve) => {
            this.finish = (how) => {
                this.clear();
                resolve(how);
            };
            if (until != null) {
                const check = setInterval(() => {
                    if (until()) this.finish("done");
                }, CHECK_MS);
                this.timers.push({clear: () => clearInterval(check)});
            }
        });
    }

    /**
     * Lets the letters appear one after another while the mouth moves.
     */
    type(text) {
        const speech = this.element.querySelector(".speech");
        speech.textContent = "";
        let shown = 0;
        let talking = false;
        const letters = setInterval(() => {
            shown = Math.min(shown + 1, text.length);
            speech.textContent = text.slice(0, shown);
            if (shown % SYLLABLE === 0 && text[shown - 1] !== " ") {
                sound.play(`voice_${this.character}`, {volume: 0.45, rate: 0.9 + Math.random() * 0.25});
            }
            if (shown >= text.length) {
                clearInterval(letters);
                clearInterval(mouth);
                this.portrait.src = portraitSrc(this.character);
            }
        }, LETTER_MS);
        const mouth = setInterval(() => {
            talking = !talking;
            this.portrait.src = portraitSrc(this.character, talking ? "talk" : "idle");
        }, MOUTH_MS);
        this.timers.push({clear: () => clearInterval(letters)}, {clear: () => clearInterval(mouth)});
        // a click on the text shows it at once
        speech.onclick = () => {
            shown = text.length - 1;
        };
    }

    blink() {
        if (!this.open || this.character == null || !this.portrait.src.endsWith("_idle.png")) return;
        this.portrait.src = portraitSrc(this.character, "blink");
        setTimeout(() => {
            if (this.portrait.src.endsWith("_blink.png")) this.portrait.src = portraitSrc(this.character);
        }, BLINK_MS);
    }

    clear() {
        for (const timer of this.timers) timer.clear();
        this.timers = [];
        this.targets.forEach((element) => element.classList.remove("tutorial-target"));
        this.targets = [];
    }

    hide() {
        this.clear();
        this.element.classList.add("hidden");
        this.finish = null;
    }
}
