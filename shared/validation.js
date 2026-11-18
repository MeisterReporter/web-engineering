// Used by the forms in the browser and by the backend, so both check exactly the same rules.

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;
export const PASSWORD_SPECIAL_CHARS = "@.#$!%*?&";

export const USERNAME_REGEX = /^[A-Za-z0-9_]{3,20}$/;
export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
export const PASSWORD_REGEX = new RegExp(
    `^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[@.#$!%*?&])[A-Za-z\\d@.#$!%*?&]{${MIN_PASSWORD_LENGTH},${MAX_PASSWORD_LENGTH}}$`,
);

/**
 * Checks a username against the naming rules.
 *
 * @param {string} username
 * @returns {string|null} Error code or null if the username is fine.
 */
export function checkUsername(username) {
    if (typeof username !== "string" || username.trim().length === 0) return "username_empty";
    if (!USERNAME_REGEX.test(username.trim())) return "invalid_username";
    return null;
}

/**
 * @param {string} email
 * @returns {string|null} Error code or null if the email is fine.
 */
export function checkEmail(email) {
    if (typeof email !== "string" || email.trim().length === 0) return "email_empty";
    if (!EMAIL_REGEX.test(email.trim())) return "invalid_email";
    return null;
}

/**
 * Checks the password rules: min. length, lower and upper case letter, digit and one of the special chars.
 *
 * @param {string} password
 * @returns {string|null} Error code or null if the password is fine.
 */
export function checkPassword(password) {
    if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) return "password_too_short";
    if (!PASSWORD_REGEX.test(password)) return "password_too_weak";
    return null;
}
