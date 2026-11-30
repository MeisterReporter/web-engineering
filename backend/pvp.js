import express from "express";
import {
    ATTACK_COOLDOWN_HOURS,
    DEFENSE_MONEY,
    MATCH_POOL_SIZE,
    MATCH_RATING_RANGE,
    PVP_LOSS_RATING,
    PVP_WIN_MONEY,
    PVP_WIN_RATING,
} from "../shared/balancing.js";
import {citySnapshot, finishTest, startTest} from "./stability.js";
import {settleMoney} from "./city.js";

const LEADERBOARD_SIZE = 20;
const LOG_SIZE = 50;

/**
 * City value per user, same as in cityStats: money spent on objects and vehicles.
 */
const CITY_VALUE = `(SELECT COALESCE(SUM(spent), 0) FROM objects WHERE city_id = cities.id)
    + (SELECT COALESCE(SUM(cost), 0) FROM vehicles WHERE city_id = cities.id)`;

/**
 * Picks a random opponent with a similar rating and city value. Never the player itself and nobody
 * the player attacked recently. The rating range is widened until somebody is found.
 */
export function findOpponent(db, user) {
    const own = db.prepare(`SELECT ${CITY_VALUE} AS value FROM cities WHERE user_id = ?`).get(user.id);
    const candidates = db
        .prepare(
            `SELECT users.id, users.username, users.rating, ${CITY_VALUE} AS value
             FROM users JOIN cities ON cities.user_id = users.id
             WHERE users.id != ? AND users.verified = 1 AND users.id NOT IN (
                 SELECT defender_id FROM tests WHERE mode = 'pvp' AND attacker_id = ? AND created_at > ?
             )`,
        )
        .all(user.id, user.id, Date.now() - ATTACK_COOLDOWN_HOURS * 3600 * 1000);
    if (candidates.length === 0) return null;

    for (let range = MATCH_RATING_RANGE; ; range *= 2) {
        const close = candidates.filter((c) => Math.abs(c.rating - user.rating) <= range);
        if (close.length === 0) continue;
        // among the players in range, the ones with a similar city value are preferred
        close.sort((a, b) => Math.abs(a.value - own.value) - Math.abs(b.value - own.value));
        const best = close.slice(0, MATCH_POOL_SIZE);
        return best[Math.floor(Math.random() * best.length)];
    }
}

/**
 * Routes for PvP attacks, the attack log and the leaderboard.
 */
export function pvpRoutes({db}) {
    const router = express.Router();

    router.post("/opponent", (request, response) => {
        if (db.prepare("SELECT 1 FROM cities WHERE user_id = ?").get(request.user.id) == null) {
            response.status(404).json({error: "no_city"});
            return;
        }
        const opponent = findOpponent(db, request.user);
        if (opponent == null) {
            response.status(404).json({error: "no_opponent"});
            return;
        }
        const test = startTest(db, {
            mode: "pvp",
            attackerId: request.user.id,
            defenderId: opponent.id,
            snapshot: citySnapshot(db, opponent.id),
        });
        response.status(201).json({...test, opponent: {username: opponent.username, rating: opponent.rating}});
    });

    router.post("/:id/finish", (request, response) => {
        const finished = finishTest(
            db,
            Number(request.params.id),
            request.user.id,
            request.body?.inputs,
            (test, result) => {
                const attackerWon = !result.defenderWon;
                return {
                    attackerMoney: attackerWon ? PVP_WIN_MONEY : 0,
                    attackerRating: attackerWon ? PVP_WIN_RATING : -Math.min(PVP_LOSS_RATING, request.user.rating),
                    defenderMoney: attackerWon ? 0 : DEFENSE_MONEY,
                };
            },
        );
        if (finished.error) {
            response.status(finished.status).json({error: finished.error});
            return;
        }
        const {test, result} = finished;
        db.transaction(() => {
            db.prepare("UPDATE users SET rating = rating + ? WHERE id = ?").run(result.attackerRating, request.user.id);
            const pay = (userId, money) => {
                const city = db.prepare("SELECT id FROM cities WHERE user_id = ?").get(userId);
                if (city == null || money <= 0) return;
                settleMoney(db, city.id);
                db.prepare("UPDATE cities SET money = money + ? WHERE id = ?").run(money, city.id);
            };
            pay(request.user.id, result.attackerMoney);
            pay(test.defender_id, result.defenderMoney);
        })();
        response.json(result);
    });

    router.get("/log", (request, response) => {
        const attacks = db
            .prepare(
                `SELECT tests.id, users.username AS attacker, users.company, tests.finished_at AS date, tests.defender_won AS defended,
                        tests.defender_money AS money, tests.health
                 FROM tests LEFT JOIN users ON users.id = tests.attacker_id
                 WHERE tests.mode = 'pvp' AND tests.status = 'done' AND tests.defender_id = ?
                 ORDER BY tests.finished_at DESC LIMIT ?`,
            )
            .all(request.user.id, LOG_SIZE);
        response.json(attacks.map((a) => ({...a, defended: a.defended === 1})));
    });

    return router;
}

/**
 * Top players by rating, with the position of the own player.
 */
export function leaderboardRoutes({db}) {
    const router = express.Router();

    router.get("/", (request, response) => {
        const top = db
            .prepare(
                "SELECT id, username, company, rating FROM users WHERE verified = 1 ORDER BY rating DESC, id ASC LIMIT ?",
            )
            .all(LEADERBOARD_SIZE);
        const rank =
            db
                .prepare("SELECT COUNT(*) FROM users WHERE verified = 1 AND (rating > ? OR (rating = ? AND id < ?))")
                .pluck()
                .get(request.user.rating, request.user.rating, request.user.id) + 1;
        response.json({
            top: top.map((user, index) => ({
                rank: index + 1,
                username: user.username,
                company: user.company,
                rating: user.rating,
                own: user.id === request.user.id,
            })),
            own: {rank, username: request.user.username, company: request.user.company, rating: request.user.rating},
        });
    });

    return router;
}
