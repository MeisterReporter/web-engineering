import fs from "fs";
import path from "path";
import {fileURLToPath} from "url";
import nodemailer from "nodemailer";

const I18N_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "frontend", "resources", "i18n");
const texts = {
    de: JSON.parse(fs.readFileSync(path.join(I18N_DIR, "de.json"), "utf8")).mail,
    en: JSON.parse(fs.readFileSync(path.join(I18N_DIR, "en.json"), "utf8")).mail,
};

/**
 * Text of a mail from the language files, same placeholders as in the frontend.
 *
 * @param {string} language - "de" or "en", anything else falls back to German.
 * @param {string} key - Key below "mail".
 * @param {Object} params
 * @returns {string}
 */
export function mailText(language, key, params) {
    let text = (texts[language] ?? texts.de)[key];
    for (const [name, value] of Object.entries(params)) {
        text = text.replaceAll(`{${name}}`, value);
    }
    return text;
}

/**
 * Creates the function used to send mails. Without SMTP_HOST the mail is only printed to the console,
 * which is enough for development and the tests.
 *
 * @param {Object} env - Usually process.env.
 * @returns {(mail: {to: string, subject: string, text: string}) => Promise<void>}
 */
export function createMailer(env) {
    if (!env.SMTP_HOST) {
        return async ({to, subject, text}) => {
            console.log(`\n--- Mail to ${to} ---\n${subject}\n\n${text}\n---------\n`);
        };
    }

    const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT ?? 587),
        secure: env.SMTP_SECURE === "true",
        auth: env.SMTP_USER ? {user: env.SMTP_USER, pass: env.SMTP_PASS} : undefined,
    });
    // the log of the server tells right at the start whether the mail server can be reached and the login works
    transport.verify().then(
        () => console.log(`Mail: connected to ${env.SMTP_HOST} as ${env.SMTP_USER ?? "-"}`),
        (error) => {
            // a refused connection comes as a group of errors (IPv4 and IPv6) without a message of its own
            const reason = error.message || error.errors?.map((e) => e.message).join(", ") || error.code;
            console.error(`Mail: no connection to ${env.SMTP_HOST}: ${reason}`);
        },
    );
    return async ({to, subject, text}) => {
        await transport.sendMail({from: env.MAIL_FROM ?? env.SMTP_USER, to, subject, text});
    };
}
