import express from "express";
import crypto from "crypto";
import {PASSENGER_BUDGET} from "../shared/balancing.js";
import {runSimulation, validateInputs} from "../shared/simulation.js";
import {cityContent} from "./city.js";

// A started test has to be finished within this time
const TEST_TIMEOUT = 15 * 60 * 1000;

/**
 * Everything the simulation needs from a city, saved when a test starts.
 */
export function citySnapshot(db, userId) {
    const city = db.prepare("SELECT * FROM cities WHERE user_id = ?").get(userId);
    if (city == null) return null;
    const {objects, lines, vehicles} = cityContent(db, city.id);
    return {heights: JSON.parse(city.heights), objects, lines, vehicles};
}

/**
 * Creates a new test row and returns what the client needs to run it.
 */
export function startTest(db, {mode, attackerId, defenderId, snapshot}) {
    const seed = crypto.randomInt(0, 2 ** 31);
    const info = db
        .prepare(
            "INSERT INTO tests (mode, attacker_id, defender_id, seed, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(mode, attackerId, defenderId, seed, JSON.stringify(snapshot), Date.now());
    return {id: Number(info.lastInsertRowid), seed, budget: PASSENGER_BUDGET, city: snapshot};
}

/**
 * Checks the inputs of a running test and simulates it on the server. Only this result counts.
 *
 * @param {(test: Object, result: Object) => {attackerMoney: number, attackerRating: number, defenderMoney: number}} rewards
 * @returns {{error: string, status: number}|{test: Object, result: Object}}
 */
export function finishTest(db, testId, userId, inputs, rewards) {
    const test = db.prepare("SELECT * FROM tests WHERE id = ? AND attacker_id = ?").get(testId, userId);
    if (test == null) return {error: "not_found", status: 404};
    if (test.status !== "running") return {error: "test_finished", status: 409};
    if (Date.now() - test.created_at > TEST_TIMEOUT) return {error: "test_expired", status: 409};

    const city = JSON.parse(test.snapshot);
    const error = validateInputs(inputs, city.heights);
    if (error != null) return {error, status: 400};

    const result = runSimulation({city, seed: test.seed, inputs});
    const reward = rewards(test, result);
    db.prepare(
        `UPDATE tests SET status = 'done', inputs = ?, defender_won = ?, health = ?, history = ?,
         attacker_money = ?, attacker_rating = ?, defender_money = ?, finished_at = ? WHERE id = ?`,
    ).run(
        JSON.stringify(inputs),
        result.defenderWon ? 1 : 0,
        result.health,
        JSON.stringify(result.history),
        reward.attackerMoney,
        reward.attackerRating,
        reward.defenderMoney,
        Date.now(),
        test.id,
    );
    return {test, result: {...result, ...reward}};
}

/**
 * Routes for the solo test. It is only practice, so there is no money and no rating.
 */
export function soloRoutes({db}) {
    const router = express.Router();

    router.post("/", (request, response) => {
        const snapshot = citySnapshot(db, request.user.id);
        if (snapshot == null) {
            response.status(404).json({error: "no_city"});
            return;
        }
        const test = startTest(db, {mode: "solo", attackerId: request.user.id, defenderId: request.user.id, snapshot});
        response.status(201).json(test);
    });

    router.post("/:id/finish", (request, response) => {
        const finished = finishTest(db, Number(request.params.id), request.user.id, request.body?.inputs, () => ({
            attackerMoney: 0,
            attackerRating: 0,
            defenderMoney: 0,
        }));
        if (finished.error) {
            response.status(finished.status).json({error: finished.error});
            return;
        }
        response.json(finished.result);
    });

    return router;
}
