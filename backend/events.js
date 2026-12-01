import express from "express";
import {EVENT_CATCH_UP, EVENT_REPEAT_MINUTES, EVENTS, RESPONSE_MINUTES} from "../shared/balancing.js";
import {allowedPolicy, changePolicy, checkPolicy, headquartersLevel} from "../shared/policy.js";
import {cityRates} from "../shared/economy.js";
import {gameYear, newTechnology, yearStart} from "../shared/era.js";
import {activeEffects, cityFacts, createEvent, eventSlot, questState, rollEvent} from "../shared/events.js";
import {cityAnswer} from "./city.js";
import {settlePromise} from "./politics.js";

/** Number of past events the client gets. */
const RECENT_EVENTS = 30;

function parseEvent(row) {
    return {...row, params: JSON.parse(row.params), quest: JSON.parse(row.quest ?? "null"), seen: row.seen === 1};
}

/**
 * Events that still run or ended after `since`.
 */
export function eventsSince(db, cityId, since) {
    return db
        .prepare("SELECT * FROM events WHERE city_id = ? AND ends_at > ? ORDER BY id")
        .all(cityId, since)
        .map(parseEvent);
}

/**
 * The latest events of a city for the client, newest first.
 */
export function recentEvents(db, cityId) {
    return db
        .prepare("SELECT * FROM events WHERE city_id = ? AND kind != 'response' ORDER BY id DESC LIMIT ?")
        .all(cityId, RECENT_EVENTS)
        .map(parseEvent);
}

export function currentEffects(db, cityId, now) {
    return activeEffects(eventsSince(db, cityId, now), now);
}

function addMoney(db, cityId, amount) {
    if (amount !== 0) db.prepare("UPDATE cities SET money = MAX(money + ?, 0) WHERE id = ?").run(amount, cityId);
}

/**
 * What events and quests look at in the city right now, see cityFacts.
 */
export function currentFacts(db, city, content, now) {
    const year = gameYear(city.created_at, now);
    const effects = currentEffects(db, city.id, now);
    const rates = cityRates(content.objects, content.vehicles, content.lines, {
        year,
        effects,
        staff: content.staff,
        policy: content.policy,
    });
    return cityFacts(content, rates);
}

/**
 * Adds news about new technology and rolls the events of the slots since the last time. New events start
 * now, also after a long time offline, so their quests have the full time. Money of an event is paid at once.
 */
export function rollEvents(db, city, content, now) {
    const insert = db.prepare(
        "INSERT INTO events (city_id, kind, params, starts_at, ends_at, quest) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const year = gameYear(city.created_at, now);
    if (year > city.tech_year) {
        for (const news of newTechnology(city.tech_year, year)) {
            const start = Math.min(yearStart(city.created_at, news.year), now);
            insert.run(city.id, "tech", JSON.stringify(news), start, start, null);
        }
        db.prepare("UPDATE cities SET tech_year = ? WHERE id = ?").run(year, city.id);
    }

    const slot = eventSlot(city.created_at, now);
    if (slot <= city.event_slot) return;
    const known = currentFacts(db, city, content, now);
    // the same report three times in a row is boring, a kind waits a while before it comes again
    const recent = new Set(
        db
            .prepare("SELECT kind FROM events WHERE city_id = ? AND starts_at > ?")
            .all(city.id, now - EVENT_REPEAT_MINUTES * 60000)
            .map((row) => row.kind),
    );
    for (let s = Math.max(city.event_slot + 1, slot - EVENT_CATCH_UP + 1); s <= slot; s++) {
        const rolled = rollEvent(city.seed, s, known, year, recent);
        if (rolled == null) continue;
        recent.add(rolled.kind);
        const event = createEvent(rolled, known, now);
        insert.run(
            city.id,
            event.kind,
            JSON.stringify(event.params),
            event.starts_at,
            event.ends_at,
            event.quest == null ? null : JSON.stringify(event.quest),
        );
        addMoney(db, city.id, event.money);
    }
    db.prepare("UPDATE cities SET event_slot = ? WHERE id = ?").run(slot, city.id);
}

/**
 * Pays the reward of reached quests and the penalty of failed ones. A reached quest can end its event
 * (the protest is over). The event is shown again, so the player sees the result.
 */
export function checkQuests(db, city, content, now) {
    const open = db
        .prepare("SELECT * FROM events WHERE city_id = ? AND quest IS NOT NULL")
        .all(city.id)
        .map(parseEvent)
        .filter((event) => event.quest.state === "open");
    if (open.length === 0) return;
    const known = currentFacts(db, city, content, now);
    for (const event of open) {
        const state = questState(event.quest, known, now);
        if (state === "open") continue;
        const quest = {...event.quest, state};
        const endsAt = state === "done" && quest.endsEvent ? Math.min(event.ends_at, now) : event.ends_at;
        db.prepare("UPDATE events SET quest = ?, ends_at = ?, seen = 0 WHERE id = ?").run(
            JSON.stringify(quest),
            endsAt,
            event.id,
        );
        addMoney(db, city.id, state === "done" ? quest.reward : -quest.penalty);
        if (event.kind === "promise") settlePromise(db, city, event, state, now);
    }
}

/**
 * Routes for the events of the own city.
 */
export function eventRoutes({db, prepareCity}) {
    const router = express.Router();

    // money, rates and events, the client asks for them regularly
    router.get("/status", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        response.json(cityAnswer(db, city.id));
    });

    // an answer to a newspaper report: it can cost money, change the company policy, end the event or
    // bring effects of its own for a while
    router.post("/events/:id/respond", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const event = db
            .prepare("SELECT * FROM events WHERE id = ? AND city_id = ?")
            .get(Number(request.params.id), city.id);
        const option = EVENTS[event?.kind]?.responses?.[request.body?.response];
        if (event == null || option == null || event.response != null) {
            response.status(event == null ? 404 : 400).json({error: event == null ? "not_found" : "invalid_request"});
            return;
        }
        const cost = option.cost ?? 0;
        if (city.money < cost) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        const now = Date.now();
        db.transaction(() => {
            addMoney(db, city.id, -cost);
            if (option.policy != null) {
                const policy = changePolicy(JSON.parse(city.policy), option.policy);
                db.prepare("UPDATE cities SET policy = ? WHERE id = ?").run(JSON.stringify(policy), city.id);
            }
            const endsAt = option.endsEvent ? Math.min(event.ends_at, now) : event.ends_at;
            db.prepare("UPDATE events SET response = ?, ends_at = ?, seen = 1 WHERE id = ?").run(
                request.body.response,
                endsAt,
                event.id,
            );
            if (option.effects != null) {
                db.prepare(
                    "INSERT INTO events (city_id, kind, params, starts_at, ends_at, seen) VALUES (?, 'response', ?, ?, ?, 1)",
                ).run(
                    city.id,
                    JSON.stringify({effects: option.effects, of: event.kind}),
                    now,
                    now + RESPONSE_MINUTES * 60000,
                );
            }
        })();
        response.json(cityAnswer(db, city.id));
    });

    // the company policy: wages, bans and security
    router.patch("/policy", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const policy = request.body?.policy;
        if (!checkPolicy(policy)) {
            response.status(400).json({error: "invalid_request"});
            return;
        }
        // the headquarters decides what can be changed, without it nothing
        const level = headquartersLevel(db.prepare("SELECT type, level FROM objects WHERE city_id = ?").all(city.id));
        if (level === 0) {
            response.status(403).json({error: "locked"});
            return;
        }
        const next = allowedPolicy(JSON.parse(city.policy ?? "null"), policy, level);
        db.prepare("UPDATE cities SET policy = ? WHERE id = ?").run(JSON.stringify(next), city.id);
        response.json(cityAnswer(db, city.id));
    });

    router.post("/events/:id/seen", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const info = db
            .prepare("UPDATE events SET seen = 1 WHERE id = ? AND city_id = ?")
            .run(Number(request.params.id), city.id);
        if (info.changes === 0) {
            response.status(404).json({error: "not_found"});
            return;
        }
        response.json({ok: true});
    });

    return router;
}
