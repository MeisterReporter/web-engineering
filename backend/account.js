import express from "express";
import bcrypt from "bcryptjs";
import {checkPassword} from "../shared/validation.js";
import {LOGO_COLORS, LOGO_SIZE} from "../shared/balancing.js";

const LANGUAGES = ["de", "en"];
const COMPANY = /^[\p{L}\p{N} .,&'-]{2,32}$/u;
const LOGO = new RegExp(`^[.0-9a-${(LOGO_COLORS - 1).toString(16)}]{${LOGO_SIZE * LOGO_SIZE}}$`);
const TUTORIAL = /^[a-z_:]{1,40}$/;
const MAX_TUTORIALS = 200;

/**
 * Routes for the own account: read, change language/password and delete.
 */
export function accountRoutes({db}) {
    const router = express.Router();

    router.get("/", (request, response) => {
        const user = request.user;
        response.json({
            id: user.id,
            username: user.username,
            email: user.email,
            language: user.language,
            rating: user.rating,
            company: user.company,
            logo: user.logo,
            tutorials: JSON.parse(user.tutorials ?? "[]"),
        });
    });

    router.get("/stats", (request, response) => {
        const stats = db
            .prepare(
                `SELECT COUNT(*) AS tests,
                    COALESCE(SUM(CASE
                        WHEN mode = 'solo' THEN defender_won
                        WHEN attacker_id = @id THEN 1 - defender_won
                        ELSE defender_won
                    END), 0) AS wins
                 FROM tests WHERE status = 'done' AND (attacker_id = @id OR (mode = 'pvp' AND defender_id = @id))`,
            )
            .get({id: request.user.id});
        const city = db.prepare("SELECT id FROM cities WHERE user_id = ?").get(request.user.id);
        const value =
            city == null
                ? 0
                : db
                      .prepare(
                          `SELECT (SELECT COALESCE(SUM(spent), 0) FROM objects WHERE city_id = @city)
                                + (SELECT COALESCE(SUM(cost), 0) FROM vehicles WHERE city_id = @city)`,
                      )
                      .pluck()
                      .get({city: city.id});
        response.json({
            tests: stats.tests,
            wins: stats.wins,
            losses: stats.tests - stats.wins,
            value: Math.round(value),
            rating: request.user.rating,
        });
    });

    router.patch("/", async (request, response) => {
        const {language, oldPassword, newPassword, company, logo, tutorialSeen} = request.body ?? {};
        if (tutorialSeen !== undefined) {
            if (typeof tutorialSeen !== "string" || !TUTORIAL.test(tutorialSeen)) {
                response.status(400).json({error: "invalid_request"});
                return;
            }
            const seen = new Set(JSON.parse(request.user.tutorials ?? "[]"));
            seen.add(tutorialSeen);
            const list = [...seen].slice(-MAX_TUTORIALS);
            db.prepare("UPDATE users SET tutorials = ? WHERE id = ?").run(JSON.stringify(list), request.user.id);
        }
        if (company !== undefined) {
            if (typeof company !== "string" || !COMPANY.test(company.trim())) {
                response.status(400).json({error: "invalid_company"});
                return;
            }
            db.prepare("UPDATE users SET company = ? WHERE id = ?").run(company.trim(), request.user.id);
        }
        if (logo !== undefined) {
            if (logo !== null && (typeof logo !== "string" || !LOGO.test(logo))) {
                response.status(400).json({error: "invalid_logo"});
                return;
            }
            db.prepare("UPDATE users SET logo = ? WHERE id = ?").run(logo, request.user.id);
        }
        if (language !== undefined) {
            if (!LANGUAGES.includes(language)) {
                response.status(400).json({error: "invalid_language"});
                return;
            }
            db.prepare("UPDATE users SET language = ? WHERE id = ?").run(language, request.user.id);
        }
        if (newPassword !== undefined) {
            if (!(await bcrypt.compare(String(oldPassword ?? ""), request.user.password_hash))) {
                response.status(403).json({error: "wrong_password"});
                return;
            }
            const error = checkPassword(newPassword);
            if (error != null) {
                response.status(400).json({error});
                return;
            }
            const hash = await bcrypt.hash(newPassword, 10);
            db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, request.user.id);
        }
        response.json({ok: true});
    });

    router.delete("/", async (request, response) => {
        if (!(await bcrypt.compare(String(request.body?.password ?? ""), request.user.password_hash))) {
            response.status(403).json({error: "wrong_password"});
            return;
        }
        db.prepare("DELETE FROM users WHERE id = ?").run(request.user.id);
        response.clearCookie("sid", {path: "/"});
        response.json({ok: true});
    });

    return router;
}
