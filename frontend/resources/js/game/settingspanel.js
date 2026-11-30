import {api} from "../api.js";
import {formatNumber, LANGUAGES, language, setLanguage, t} from "../i18n.js";
import {showInfoLabel} from "../core.js";
import {checkPassword} from "@shared/validation.js";
import {SidePanel} from "../components/panels.js";
import {sound} from "./sound.js";

/**
 * Profile with stats, language, password change and account deletion.
 */
export class SettingsPanel {
    /**
     * @param {HTMLElement} element
     * @param {Object} handlers
     * @param {() => void} handlers.onChangeLand
     */
    constructor(element, {onChangeLand}) {
        this.element = element;
        element.addEventListener("panel-open", () => this.load());
        element.querySelector("#change-land").addEventListener("click", () => {
            SidePanel.close(element);
            onChangeLand();
        });
        element.querySelector("#logout").addEventListener("click", async () => {
            await api("POST", "/auth/logout");
            location.href = "/";
        });

        const languages = element.querySelector(".languages");
        for (const key of Object.keys(LANGUAGES)) {
            const button = document.createElement("button");
            button.classList.add("outlined", "language");
            button.setAttribute("language", key);
            button.textContent = t(`languages.${key}`);
            button.addEventListener("click", () => this.changeLanguage(key));
            languages.appendChild(button);
        }

        // music, effects and surroundings each have their own volume
        for (const slider of element.querySelectorAll(".sound-settings input")) {
            slider.value = String(sound.volumes[slider.dataset.channel]);
            slider.addEventListener("input", () => sound.setVolume(slider.dataset.channel, Number(slider.value)));
        }

        document.forms["change-password"].addEventListener("submit", (e) => this.changePassword(e));
        document.forms["delete-account"].addEventListener("submit", (e) => this.deleteAccount(e));
    }

    async load() {
        const stats = await api("GET", "/me/stats");
        for (const key of ["tests", "wins", "losses", "value", "rating"]) {
            this.element.querySelector(`.stat-${key}`).textContent = formatNumber(stats[key]);
        }
        this.element.querySelectorAll(".language").forEach((button) => {
            button.classList.toggle("active", button.getAttribute("language") === language());
        });
    }

    async changeLanguage(key) {
        await api("PATCH", "/me", {language: key});
        setLanguage(key);
        // most texts are created by code, a reload is the easiest way to get all of them
        location.reload();
    }

    async changePassword(event) {
        event.preventDefault();
        const form = event.target;
        const field = form["new-password"];
        const error = checkPassword(field.value);
        if (error != null) {
            showInfoLabel(field, t(`errors.${error}`), "error", true);
            return;
        }
        try {
            await api("PATCH", "/me", {oldPassword: form["old-password"].value, newPassword: field.value});
            form.reset();
            showInfoLabel(field, t("settings.passwordChanged"), "success", true);
        } catch (e) {
            showInfoLabel(field, t(`errors.${e.code}`), "error", true);
        }
    }

    async deleteAccount(event) {
        event.preventDefault();
        const field = event.target["delete-password"];
        try {
            await api("DELETE", "/me", {password: field.value});
            location.href = "/";
        } catch (e) {
            showInfoLabel(field, t(`errors.${e.code}`), "error", true);
        }
    }
}
