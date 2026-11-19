import {MIN_PASSWORD_LENGTH} from "./constants.js";
import {showInfoLabel} from "./core.js";
import {api} from "./api.js";
import {checkEmail, checkPassword, checkUsername} from "@shared/validation.js";

// TODO: move into the language files
const MESSAGES = {
    username_empty: "Benutzername darf nicht leer sein.",
    invalid_username: "Spielername: 3 bis 20 Zeichen, nur Buchstaben, Zahlen und _.",
    email_empty: "E-Mail darf nicht leer sein.",
    invalid_email: "E-Mail entspricht keinem gültigen format.",
    password_too_short: `Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen lang sein.`,
    password_too_weak:
        "Passwort muss mindestens einen Großbuchstaben, einen Kleinbuchstaben, eine Zahl und ein Sonderzeichen enthalten.",
    username_taken: "Der Spielername ist schon vergeben.",
    email_taken: "Die E-Mail wird schon verwendet.",
    invalid_credentials: "Spielername oder Passwort falsch.",
    not_verified: "Bitte bestätige zuerst deine E-Mail.",
    invalid_token: "Der Link ist ungültig.",
    token_expired: "Der Link ist abgelaufen.",
    server_error: "Etwas ist schiefgelaufen.",
};

function message(code) {
    return MESSAGES[code] ?? MESSAGES.server_error;
}

export function validateLogin() {
    let valid = true;

    const form = document.forms["login"];

    const usernameField = form["username"];
    if (usernameField == null) {
        console.error("validateLogin: Could not find username field in login form");
        valid = false;
    }
    const passwordField = form["password"];
    if (passwordField == null) {
        console.error("validateLogin: Could not find password field in login form");
        valid = false;
    }

    showInfoLabel(usernameField, "", "info", false);
    showInfoLabel(passwordField, "", "info", false);

    const username = usernameField.value.trim();
    if (username.length <= 0) {
        showInfoLabel(usernameField, message("username_empty"), "error", true);
        valid = false;
    }
    const password = passwordField.value;
    if (password.length < MIN_PASSWORD_LENGTH) {
        showInfoLabel(passwordField, message("password_too_short"), "error", true);
        valid = false;
    }

    return valid;
}

export function validateRegister() {
    let valid = true;

    const form = document.forms["register"];

    const usernameField = form["username"];
    if (usernameField == null) {
        console.error("validateRegister: Could not find username field in register form");
        valid = false;
    }
    const emailField = form["email"];
    if (emailField == null) {
        console.error("validateRegister: Could not find email field in register form");
        valid = false;
    }
    const passwordField = form["password"];
    if (passwordField == null) {
        console.error("validateRegister: Could not find password field in register form");
        valid = false;
    }

    showInfoLabel(usernameField, "", "info", false);
    showInfoLabel(emailField, "", "info", false);
    showInfoLabel(passwordField, "", "info", false);

    const usernameError = checkUsername(usernameField.value);
    if (usernameError != null) {
        showInfoLabel(usernameField, message(usernameError), "error", true);
        valid = false;
    }
    const emailError = checkEmail(emailField.value);
    if (emailError != null) {
        showInfoLabel(emailField, message(emailError), "error", true);
        valid = false;
    }
    const passwordError = checkPassword(passwordField.value);
    if (passwordError != null) {
        showInfoLabel(passwordField, message(passwordError), "error", true);
        valid = false;
    }

    return valid;
}

export async function submitLogin(event) {
    event.preventDefault();
    if (!validateLogin()) return;

    const form = document.forms["login"];
    try {
        await api("POST", "/auth/login", {username: form["username"].value.trim(), password: form["password"].value});
        location.href = "/game.html";
    } catch (e) {
        showInfoLabel(form["password"], message(e.code), "error", true);
    }
}

export async function submitRegister(event) {
    event.preventDefault();
    if (!validateRegister()) return;

    const form = document.forms["register"];
    try {
        await api("POST", "/auth/register", {
            username: form["username"].value.trim(),
            email: form["email"].value.trim(),
            password: form["password"].value,
            language: document.documentElement.lang,
        });
        form.reset();
        showInfoLabel(
            form["password"],
            "Fast geschafft! Wir haben dir einen Bestätigungslink geschickt.",
            "success",
            true,
        );
    } catch (e) {
        const field = e.code.startsWith("email") || e.code === "invalid_email" ? form["email"] : form["username"];
        showInfoLabel(field, message(e.code), "error", true);
    }
}

/**
 * Sends the mail form for "forgot password" or "resend verification link", depending on `kind`.
 */
export async function submitMailRequest(event, kind) {
    event.preventDefault();
    const form = event.target;
    const field = form["email"];
    const error = checkEmail(field.value);
    if (error != null) {
        showInfoLabel(field, message(error), "error", true);
        return;
    }
    await api("POST", kind === "reset" ? "/auth/forgot" : "/auth/resend", {email: field.value.trim()});
    showInfoLabel(field, "Falls die E-Mail bei uns bekannt ist, ist der Link unterwegs.", "success", true);
}

export async function submitReset(event) {
    event.preventDefault();
    const form = document.forms["reset"];
    const field = form["password"];
    const error = checkPassword(field.value);
    if (error != null) {
        showInfoLabel(field, message(error), "error", true);
        return;
    }
    const token = new URLSearchParams(location.search).get("reset");
    try {
        await api("POST", "/auth/reset", {token, password: field.value});
        form.reset();
        showInfoLabel(field, "Passwort geändert, du kannst dich jetzt anmelden.", "success", true);
    } catch (e) {
        showInfoLabel(field, message(e.code), "error", true);
    }
}

/**
 * Shows the result of the verification link or the reset form, depending on the url parameters.
 */
function handleUrlParameters() {
    const params = new URLSearchParams(location.search);
    const notice = document.getElementById("notice");
    if (params.has("verified") && notice != null) {
        const ok = params.get("verified") === "1";
        notice.textContent = ok
            ? "E-Mail bestätigt! Du kannst dich jetzt anmelden."
            : message(params.get("error") ?? "invalid_token");
        notice.classList.add(ok ? "text-win" : "text-lose");
        notice.classList.remove("hidden");
    }
    if (params.has("reset")) {
        document.getElementById("reset-overlay")?.classList.remove("hidden");
    }
}

document.addEventListener("DOMContentLoaded", () => {
    handleUrlParameters();
});
