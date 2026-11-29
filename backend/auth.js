import express from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import {checkEmail, checkPassword, checkUsername} from "../shared/validation.js";
import {mailText} from "./mail.js";

const SESSION_COOKIE = "sid";
const SESSION_DAYS = 30;
const VERIFY_TOKEN_HOURS = 24;
const RESET_TOKEN_HOURS = 1;
const BCRYPT_ROUNDS = 10;

const HOUR = 60 * 60 * 1000;

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function readCookie(request, name) {
    const header = request.headers.cookie;
    if (header == null) return null;
    for (const part of header.split(";")) {
        const [key, ...rest] = part.trim().split("=");
        if (key === name) return decodeURIComponent(rest.join("="));
    }
    return null;
}

/**
 * Creates a random token, stores its hash with the given kind and returns the plain token (only sent by mail).
 */
function createToken(db, userId, kind, hours) {
    const token = crypto.randomBytes(32).toString("hex");
    db.prepare("DELETE FROM tokens WHERE user_id = ? AND kind = ?").run(userId, kind);
    db.prepare("INSERT INTO tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)").run(
        hashToken(token),
        userId,
        kind,
        Date.now() + hours * HOUR,
    );
    return token;
}

/**
 * Looks up a token and deletes it, so every token can only be used once.
 *
 * @returns {{userId: number}|{error: string}}
 */
function useToken(db, token, kind) {
    if (typeof token !== "string" || token.length === 0) return {error: "invalid_token"};
    const row = db.prepare("SELECT * FROM tokens WHERE token_hash = ? AND kind = ?").get(hashToken(token), kind);
    if (row == null) return {error: "invalid_token"};
    db.prepare("DELETE FROM tokens WHERE token_hash = ?").run(row.token_hash);
    if (row.expires_at < Date.now()) return {error: "token_expired"};
    return {userId: row.user_id};
}

/**
 * Express middleware, answers with 401 if there is no valid session. Otherwise `request.user` is set.
 *
 * @param {import("better-sqlite3").Database} db
 * @returns {import("express").RequestHandler}
 */
export function requireLogin(db) {
    const findSession = db.prepare(
        "SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?",
    );
    return (request, response, next) => {
        const token = readCookie(request, SESSION_COOKIE);
        const user = token == null ? null : findSession.get(hashToken(token), Date.now());
        if (user == null) {
            response.status(401).json({error: "unauthorized"});
            return;
        }
        request.user = user;
        next();
    };
}

/**
 * Routes for registration, email verification, login/logout and the password reset.
 *
 * @param {Object} options
 * @param {import("better-sqlite3").Database} options.db
 * @param {(mail: {to: string, subject: string, text: string}) => Promise<void>} options.sendMail
 * @param {string} options.appUrl - Base url used in the mail links.
 * @param {boolean} options.secureCookies
 * @returns {import("express").Router}
 */
export function authRoutes({db, sendMail, appUrl, secureCookies}) {
    const router = express.Router();

    const sendVerifyMail = async (user) => {
        const token = createToken(db, user.id, "verify", VERIFY_TOKEN_HOURS);
        await sendMail({
            to: user.email,
            subject: mailText(user.language, "verifySubject", {}),
            text: mailText(user.language, "verifyText", {
                username: user.username,
                link: `${appUrl}/api/auth/verify?token=${token}`,
            }),
        });
    };

    router.post("/register", async (request, response) => {
        const {username, email, password, language} = request.body ?? {};
        const error = checkUsername(username) ?? checkEmail(email) ?? checkPassword(password);
        if (error != null) {
            response.status(400).json({error});
            return;
        }

        const name = username.trim();
        const mail = email.trim();
        if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(name)) {
            response.status(409).json({error: "username_taken"});
            return;
        }
        if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(mail)) {
            response.status(409).json({error: "email_taken"});
            return;
        }

        const lang = language === "en" ? "en" : "de";
        const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
        const info = db
            .prepare("INSERT INTO users (username, email, password_hash, language, created_at) VALUES (?, ?, ?, ?, ?)")
            .run(name, mail, hash, lang, Date.now());
        await sendVerifyMail({id: info.lastInsertRowid, username: name, email: mail, language: lang});
        response.status(201).json({ok: true});
    });

    router.get("/verify", (request, response) => {
        const result = useToken(db, request.query.token, "verify");
        if (result.error) {
            response.redirect(`/?verified=0&error=${result.error}`);
            return;
        }
        db.prepare("UPDATE users SET verified = 1 WHERE id = ?").run(result.userId);
        response.redirect("/?verified=1");
    });

    router.post("/resend", async (request, response) => {
        const user = db.prepare("SELECT * FROM users WHERE email = ?").get(String(request.body?.email ?? "").trim());
        // Same answer whether the mail exists or not, otherwise this could be used to find registered mails.
        if (user != null && !user.verified) {
            await sendVerifyMail(user);
        }
        response.json({ok: true});
    });

    router.post("/login", async (request, response) => {
        const {username, password} = request.body ?? {};
        if (typeof username !== "string" || typeof password !== "string") {
            response.status(400).json({error: "invalid_credentials"});
            return;
        }
        const user = db
            .prepare("SELECT * FROM users WHERE username = ? OR email = ?")
            .get(username.trim(), username.trim());
        if (user == null || !(await bcrypt.compare(password, user.password_hash))) {
            response.status(401).json({error: "invalid_credentials"});
            return;
        }
        if (!user.verified) {
            response.status(403).json({error: "not_verified"});
            return;
        }

        const token = crypto.randomBytes(32).toString("hex");
        const expires = Date.now() + SESSION_DAYS * 24 * HOUR;
        db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
        db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
            hashToken(token),
            user.id,
            expires,
        );
        response.cookie(SESSION_COOKIE, token, {
            httpOnly: true,
            sameSite: "lax",
            secure: secureCookies,
            expires: new Date(expires),
            path: "/",
        });
        response.json({ok: true, username: user.username});
    });

    router.post("/logout", (request, response) => {
        const token = readCookie(request, SESSION_COOKIE);
        if (token != null) {
            db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
        }
        response.clearCookie(SESSION_COOKIE, {path: "/"});
        response.json({ok: true});
    });

    router.post("/forgot", async (request, response) => {
        const user = db.prepare("SELECT * FROM users WHERE email = ?").get(String(request.body?.email ?? "").trim());
        if (user != null) {
            const token = createToken(db, user.id, "reset", RESET_TOKEN_HOURS);
            await sendMail({
                to: user.email,
                subject: mailText(user.language, "resetSubject", {}),
                text: mailText(user.language, "resetText", {
                    username: user.username,
                    link: `${appUrl}/?reset=${token}`,
                }),
            });
        }
        response.json({ok: true});
    });

    router.post("/reset", async (request, response) => {
        const {token, password} = request.body ?? {};
        const error = checkPassword(password);
        if (error != null) {
            response.status(400).json({error});
            return;
        }
        const result = useToken(db, token, "reset");
        if (result.error) {
            response.status(400).json({error: result.error});
            return;
        }
        const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
        db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, result.userId);
        // A reset counts as proof of owning the mail address.
        db.prepare("UPDATE users SET verified = 1 WHERE id = ?").run(result.userId);
        db.prepare("DELETE FROM sessions WHERE user_id = ?").run(result.userId);
        response.json({ok: true});
    });

    return router;
}
