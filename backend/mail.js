import nodemailer from "nodemailer";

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
    return async ({to, subject, text}) => {
        await transport.sendMail({from: env.MAIL_FROM ?? env.SMTP_USER, to, subject, text});
    };
}
