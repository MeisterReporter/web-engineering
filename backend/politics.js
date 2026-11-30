import express from "express";
import {LAW_MINUTES, LAWS, POLITICS, RESPONSE_MINUTES} from "../shared/balancing.js";
import {
    bribeCost,
    cityPoliticians,
    favorNow,
    influence,
    majority,
    politicsOpen,
    promiseQuest,
} from "../shared/politics.js";
import {createRandom} from "../shared/random.js";
import {cityAnswer, cityContent} from "./city.js";
import {currentFacts} from "./events.js";

const MINUTE = 60 * 1000;

/**
 * The politicians of a city with how much they like the company now, and the laws that run.
 */
export function politicsState(db, city, now = Date.now()) {
    const rows = new Map(
        db
            .prepare("SELECT * FROM politicians WHERE city_id = ?")
            .all(city.id)
            .map((r) => [r.idx, r]),
    );
    const politicians = cityPoliticians(city.seed).map((p) => ({...p, favor: favorNow(rows.get(p.index), now)}));
    const laws = db
        .prepare("SELECT params, ends_at FROM events WHERE city_id = ? AND kind = 'law' AND ends_at > ?")
        .all(city.id, now)
        .map((row) => ({...JSON.parse(row.params), ends_at: row.ends_at}));
    return {politicians, influence: influence(politicians.map((p) => p.favor)), majority: majority(), laws};
}

function setFavor(db, cityId, index, favor, now) {
    db.prepare(
        "INSERT INTO politicians (city_id, idx, favor, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (city_id, idx) DO UPDATE SET favor = excluded.favor, updated_at = excluded.updated_at",
    ).run(cityId, index, Math.min(Math.max(favor, 0), 1), now);
}

function insertEvent(db, cityId, kind, params, now, minutes, quest = null, seen = 0) {
    db.prepare(
        "INSERT INTO events (city_id, kind, params, starts_at, ends_at, quest, seen) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(
        cityId,
        kind,
        JSON.stringify(params),
        now,
        now + minutes * MINUTE,
        quest == null ? null : JSON.stringify(quest),
        seen,
    );
}

/**
 * A promise was kept or broken: a broken one costs the favor of the politician and the opinion of the public.
 */
export function settlePromise(db, city, event, state, now) {
    if (state !== "failed") return;
    const {politician} = event.params;
    const row = db.prepare("SELECT * FROM politicians WHERE city_id = ? AND idx = ?").get(city.id, politician);
    setFavor(db, city.id, politician, favorNow(row, now) + POLITICS.promise.broken, now);
    insertEvent(
        db,
        city.id,
        "response",
        {effects: [{key: "opinion", value: -0.05}], of: "promise"},
        now,
        RESPONSE_MINUTES,
        null,
        1,
    );
}

/**
 * Routes of the politics: donations, gifts, promises and laws.
 */
export function politicsRoutes({db, prepareCity}) {
    const router = express.Router();

    const answer = (response, city, status = 200) => {
        response.status(status).json({...cityAnswer(db, city.id), politics: politicsState(db, city)});
    };
    // a small company isn't worth the time of the politicians
    const closed = (response, city) => {
        const staff = db.prepare("SELECT COUNT(*) FROM staff WHERE city_id = ?").pluck().get(city.id);
        if (politicsOpen(staff)) return false;
        response.status(403).json({error: "locked"});
        return true;
    };

    router.get("/politics", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        response.json(politicsState(db, city));
    });

    // with the majority of the politicians the company makes a law, the newspaper always reports it
    router.post("/politics/laws/:key", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null || closed(response, city)) return;
        const law = LAWS[request.params.key];
        if (law == null) {
            response.status(400).json({error: "invalid_request"});
            return;
        }
        const now = Date.now();
        const state = politicsState(db, city, now);
        if (state.influence < state.majority) {
            response.status(409).json({error: "no_majority"});
            return;
        }
        if (state.laws.some((l) => l.law === request.params.key)) {
            response.status(409).json({error: "law_active"});
            return;
        }
        if (city.money < law.cost) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        db.transaction(() => {
            db.prepare("UPDATE cities SET money = money - ? WHERE id = ?").run(law.cost, city.id);
            insertEvent(db, city.id, "law", {law: request.params.key, effects: law.effects}, now, LAW_MINUTES, null, 1);
            insertEvent(db, city.id, "lobby_report", {law: request.params.key}, now, 30);
        })();
        answer(response, city, 201);
    });

    router.post("/politics/:index/:action", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null || closed(response, city)) return;
        const {action} = request.params;
        const politician = cityPoliticians(city.seed)[Number(request.params.index)];
        if (politician == null || !["donation", "gift", "promise"].includes(action)) {
            response.status(400).json({error: "invalid_request"});
            return;
        }
        const now = Date.now();
        const row = db
            .prepare("SELECT * FROM politicians WHERE city_id = ? AND idx = ?")
            .get(city.id, politician.index);
        const favor = favorNow(row, now);
        if (action === "promise") {
            const open = db
                .prepare("SELECT quest, params FROM events WHERE city_id = ? AND kind = 'promise'")
                .all(city.id)
                .some(
                    (e) => JSON.parse(e.params).politician === politician.index && JSON.parse(e.quest).state === "open",
                );
            if (open) {
                response.status(409).json({error: "promise_open"});
                return;
            }
            const random = createRandom(now % 1000003);
            const {goal, target} = promiseQuest(random, currentFacts(db, city, cityContent(db, city.id), now));
            const quest = {
                goal,
                target,
                deadline: now + POLITICS.promise.minutes * MINUTE,
                reward: 0,
                penalty: 0,
                state: "open",
            };
            insertEvent(db, city.id, "promise", {politician: politician.index, name: politician.name}, now, 0, quest);
            setFavor(db, city.id, politician.index, favor + POLITICS.promise.favor, now);
            answer(response, city);
            return;
        }
        const cost = bribeCost(action, politician);
        if (city.money < cost) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        db.transaction(() => {
            db.prepare("UPDATE cities SET money = money - ? WHERE id = ?").run(cost, city.id);
            setFavor(db, city.id, politician.index, favor + POLITICS[action].favor * (0.5 + politician.greed), now);
            if (POLITICS[action].opinion !== 0) {
                const effects = [{key: "opinion", value: POLITICS[action].opinion}];
                insertEvent(db, city.id, "response", {effects, of: action}, now, RESPONSE_MINUTES, null, 1);
            }
            // sometimes the newspaper finds out
            if (Math.random() < POLITICS[action].scandal) insertEvent(db, city.id, "lobby_report", {}, now, 30);
        })();
        answer(response, city);
    });

    return router;
}
