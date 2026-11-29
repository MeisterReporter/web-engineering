import de from "../i18n/de.json";
import en from "../i18n/en.json";

export const LANGUAGES = {de, en};
const STORAGE_KEY = "language";
const DEFAULT_LANGUAGE = "de";

/**
 * Saved language, otherwise the browser language, otherwise German.
 */
function detectLanguage() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (LANGUAGES[saved] != null) return saved;
    const browser = (navigator.language ?? "").slice(0, 2).toLowerCase();
    return LANGUAGES[browser] != null ? browser : DEFAULT_LANGUAGE;
}

let current = detectLanguage();
document.documentElement.lang = current;

/**
 * Returns the text for a key in the current language. `{name}` placeholders are replaced with the params.
 * Missing keys are returned as they are, so they are easy to spot.
 *
 * @param {string} key - Dot separated key, e.g. "hud.money".
 * @param {Object} [params]
 * @returns {string}
 */
export function t(key, params = {}) {
    let text = key.split(".").reduce((node, part) => node?.[part], LANGUAGES[current]);
    if (typeof text !== "string") {
        console.warn("t: missing key " + key);
        return key;
    }
    for (const [name, value] of Object.entries(params)) {
        text = text.replaceAll(`{${name}}`, value);
    }
    return text;
}

export function language() {
    return current;
}

/**
 * Switches the language, saves it in the browser and translates the page again.
 * Texts that were created by code have to be updated by the caller.
 */
export function setLanguage(language) {
    if (LANGUAGES[language] == null) {
        console.warn("setLanguage: unknown language " + language);
        return;
    }
    current = language;
    localStorage.setItem(STORAGE_KEY, language);
    document.documentElement.lang = language;
    applyTranslations();
}

/**
 * Fills all elements with a `data-i18n` attribute. `data-i18n-attr="placeholder"` sets an attribute instead.
 */
export function applyTranslations(root = document) {
    root.querySelectorAll("[data-i18n]").forEach((element) => {
        const key = element.attributes.getNamedItem("data-i18n").value;
        const attribute = element.attributes.getNamedItem("data-i18n-attr")?.value ?? null;
        if (attribute == null) {
            element.textContent = t(key);
        } else {
            element.setAttribute(attribute, t(key));
        }
    });
}

/**
 * Formats money and other numbers for the current language.
 */
export function formatNumber(value, digits = 0) {
    return value.toLocaleString(current, {maximumFractionDigits: digits, minimumFractionDigits: digits});
}
