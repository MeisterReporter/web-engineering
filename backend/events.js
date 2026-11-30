import express from "express";
import {EVENT_CATCH_UP} from "../shared/balancing.js";
import {cityRates} from "../shared/economy.js";
import {gameYear, newTechnology, yearStart} from "../shared/era.js";
import {activeEffects, cityFacts, createEvent, eventSlot, questState, rollEvent} from "../shared/events.js";
import {cityAnswer} from "./city.js";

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
        .prepare("SELECT * FROM events WHERE city_id = ? ORDER BY id DESC LIMIT ?")
        .all(cityId, RECENT_EVENTS)
        .map(parseEvent);
}

export function currentEffects(db, cityId, now) {
    return activeEffects(eventsSince(db, cityId, now), now);
}

function addMoney(db, cityId, amount) {
    if (amount !== 0) db.prepare("UPDATE cities SET money = MAX(money + ?, 0) WHERE id = ?").run(amount, cityId);
}

function facts(db, city, content, now) {
    const year = gameYear(city.created_at, now);
    const effects = currentEffects(db, city.id, now);
    const rates = cityRates(content.objects, content.vehicles, content.lines, {year, effects, staff: content.staff});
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
    const known = facts(db, city, content, now);
    for (let s = Math.max(city.event_slot + 1, slot - EVENT_CATCH_UP + 1); s <= slot; s++) {
        const rolled = rollEvent(city.seed, s, known, year);
        if (rolled == null) continue;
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
    const known = facts(db, city, content, now);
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
