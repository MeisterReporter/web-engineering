import express from "express";
import {RESEARCH} from "../shared/balancing.js";
import {gameYear} from "../shared/era.js";
import {labDesign, labProblem, researchDuration, researchProblem, researchState} from "../shared/research.js";
import {cityAnswer} from "./city.js";

const NAME = /^.{1,40}$/u;
const MAX_MARKET_PRICE = 10000000;
// to check only the shape of a draft: as if everything was researched
const ALL_TECHS = new Set(Object.keys(RESEARCH));

/**
 * Research of a company and the designs of its lab (drafts and released ones).
 */
export function labState(db, userId) {
    const research = db.prepare("SELECT tech, started_at, ready_at FROM research WHERE user_id = ?").all(userId);
    const designs = db
        .prepare("SELECT * FROM designs WHERE user_id = ? AND kind != 'tender' ORDER BY id")
        .all(userId)
        .map((row) => ({
            ...JSON.parse(row.data),
            id: `custom:${row.id}`,
            kind: row.kind,
            produced: row.produced,
            marketPrice: row.market_price,
        }));
    return {research, designs};
}

function validDraft(body) {
    const {name, type, drive, layout} = body ?? {};
    return typeof name === "string" &&
        NAME.test(name.trim()) &&
        typeof type === "string" &&
        typeof drive === "string" &&
        layout != null &&
        typeof layout === "object"
        ? {name: name.trim(), type, drive, layout}
        : null;
}

/**
 * Routes of the lab: research and own vehicle designs. A lab has to stand in the city for research and
 * for releasing a design to the production.
 */
export function labRoutes({db, prepareCity}) {
    const router = express.Router();

    const labLevel = (cityId) =>
        db.prepare("SELECT MAX(level) FROM objects WHERE city_id = ? AND type = 'tech_lab'").pluck().get(cityId) ?? 0;
    const done = (userId, now) =>
        researchState(db.prepare("SELECT tech, ready_at FROM research WHERE user_id = ?").all(userId), now);
    const pay = (city, amount) => db.prepare("UPDATE cities SET money = money - ? WHERE id = ?").run(amount, city.id);
    const answer = (response, city, status = 200) => {
        response.status(status).json({...cityAnswer(db, city.id), lab: labState(db, city.user_id)});
    };
    const findDraft = (request, response, city) => {
        const row = db
            .prepare("SELECT * FROM designs WHERE id = ? AND user_id = ? AND kind = 'draft'")
            .get(Number(request.params.id), city.user_id);
        if (row == null) response.status(404).json({error: "not_found"});
        return row;
    };

    router.get("/lab", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        response.json(labState(db, city.user_id));
    });

    router.post("/lab/research", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const tech = request.body?.tech;
        const level = labLevel(city.id);
        if (level === 0) {
            response.status(409).json({error: "no_lab"});
            return;
        }
        const now = Date.now();
        const problem = researchProblem(tech, done(city.user_id, now), level);
        if (problem != null) {
            response.status(problem === "invalid_request" ? 400 : 409).json({error: problem});
            return;
        }
        const cost = RESEARCH[tech].cost;
        if (city.money < cost) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        // a research that was given up before starts again
        db.prepare("DELETE FROM research WHERE user_id = ? AND tech = ?").run(city.user_id, tech);
        db.prepare("INSERT INTO research (user_id, tech, started_at, ready_at) VALUES (?, ?, ?, ?)").run(
            city.user_id,
            tech,
            now,
            now + researchDuration(tech, level),
        );
        pay(city, cost);
        answer(response, city, 201);
    });

    router.post("/lab/designs", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const draft = validDraft(request.body);
        if (draft == null) {
            response.status(400).json({error: "invalid_request"});
            return;
        }
        if (labProblem(draft, ALL_TECHS, Infinity) === "invalid_layout") {
            response.status(400).json({error: "invalid_layout"});
            return;
        }
        db.prepare("INSERT INTO designs (user_id, data, created_at, kind) VALUES (?, ?, ?, 'draft')").run(
            city.user_id,
            JSON.stringify(draft),
            Date.now(),
        );
        answer(response, city, 201);
    });

    router.put("/lab/designs/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const row = findDraft(request, response, city);
        if (row == null) return;
        const draft = validDraft(request.body);
        if (draft == null || labProblem(draft, ALL_TECHS, Infinity) === "invalid_layout") {
            response.status(400).json({error: "invalid_layout"});
            return;
        }
        db.prepare("UPDATE designs SET data = ? WHERE id = ?").run(JSON.stringify(draft), row.id);
        answer(response, city);
    });

    router.delete("/lab/designs/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const row = findDraft(request, response, city);
        if (row == null) return;
        db.prepare("DELETE FROM designs WHERE id = ?").run(row.id);
        answer(response, city);
    });

    // a released design can be offered to the other companies for a price, null takes it back
    router.put("/lab/designs/:id/offer", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const price = request.body?.price;
        if (price !== null && !(Number.isInteger(price) && price > 0 && price <= MAX_MARKET_PRICE)) {
            response.status(400).json({error: "invalid_request"});
            return;
        }
        const info = db
            .prepare("UPDATE designs SET market_price = ? WHERE id = ? AND user_id = ? AND kind = 'lab'")
            .run(price, Number(request.params.id), city.user_id);
        if (info.changes === 0) {
            response.status(404).json({error: "not_found"});
            return;
        }
        answer(response, city);
    });

    // the development is paid once, after it the design can be built and doesn't change anymore
    router.post("/lab/designs/:id/release", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const row = findDraft(request, response, city);
        if (row == null) return;
        if (labLevel(city.id) === 0) {
            response.status(409).json({error: "no_lab"});
            return;
        }
        const now = Date.now();
        const year = gameYear(city.created_at, now);
        const state = done(city.user_id, now);
        const draft = JSON.parse(row.data);
        const problem = labProblem(draft, state.done, year);
        if (problem != null) {
            response.status(409).json({error: problem});
            return;
        }
        const design = labDesign(draft, state.done, year);
        if (city.money < design.designFee) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        db.prepare("UPDATE designs SET data = ?, kind = 'lab' WHERE id = ?").run(JSON.stringify(design), row.id);
        pay(city, design.designFee);
        answer(response, city);
    });

    return router;
}
