import de from "../i18n/de.json";

const LANGUAGES = {de};
let current = "de";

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
