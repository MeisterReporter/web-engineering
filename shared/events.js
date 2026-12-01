import {
    BUILDINGS,
    DRIVES,
    EVENT_CHANCE,
    EVENT_GRACE_SLOTS,
    EVENT_SLOT_MINUTES,
    EVENTS,
    MANY_BANS,
    MORALE,
    PARKS,
    VEHICLES,
    VISITORS,
} from "./balancing.js";
import {banCount, companyPolicy} from "./policy.js";
import {createRandom, pick} from "./random.js";
import {vehicleStats} from "./vehicles.js";

const MINUTE = 60 * 1000;

/**
 * Number of the event slot of a city at a point in time. Every slot can bring one event.
 */
export function eventSlot(founded, now) {
    return Math.floor((now - founded) / (EVENT_SLOT_MINUTES * MINUTE));
}

/**
 * What events and quests look at in a city.
 *
 * @param {{objects: Object[], vehicles: Object[], lines: Object[]}} content
 * @param {{riders: number, satisfaction: number|null}} rates - See cityRates.
 */
export function cityFacts({objects, vehicles, lines, policy: raw}, rates) {
    const policy = companyPolicy(raw);
    const crews = Object.values(rates.staff?.crews ?? {});
    const crewAverage = (key) => (crews.length === 0 ? 0.5 : crews.reduce((sum, c) => sum + c[key], 0) / crews.length);
    const stats = vehicles.map((v) => ({type: v.design.type, ...vehicleStats(v.design, v.cars)}));
    const buses = stats.filter((s) => s.type === "bus");
    const relativePrice = (line) =>
        (line.price ?? VEHICLES[line.type].ticketPrice.default) / VEHICLES[line.type].ticketPrice.default;
    return {
        lines: lines.length,
        vehicles: vehicles.length,
        noisy: stats.filter((s) => s.noise >= 1).length,
        buses: buses.length,
        cleanBuses:
            buses.length === 0 ? 1 : buses.filter((s) => DRIVES.bus[s.drive].emissions === 0).length / buses.length,
        // the most expensive line compared with the normal price of its type
        price: Math.max(0, ...lines.map(relativePrice)),
        steam: stats.filter((s) => s.drive === "steam").length,
        riders: rates.riders,
        satisfaction: rates.satisfaction ?? 0,
        trainStation: objects.some((o) => BUILDINGS[o.type].station === "train"),
        morale: rates.public?.morale ?? MORALE.base,
        opinion: rates.public?.opinion ?? 0.5,
        safety: crewAverage("safety"),
        friendliness: crewAverage("friendliness"),
        // the security that is there, as many people as needed or less
        security: Math.round(policy.security * (rates.staff?.securityShare ?? 1)),
        bans: banCount(policy),
        stops: objects.filter((o) => BUILDINGS[o.type].station != null).length,
        electric: stats.filter((s) => DRIVES[s.type][s.drive].energy === "power").length,
        parks: objects.filter((o) => PARKS.includes(o.type)).length,
        staff: rates.staff == null ? 0 : Object.values(rates.staff.have).reduce((a, b) => a + b, 0),
    };
}

// conditions for EVENTS[kind].requires
const REQUIREMENTS = {
    lines: (facts) => facts.lines > 0,
    noisy: (facts) => facts.noisy >= 2,
    expensive: (facts) => facts.price > 1,
    dirtyBuses: (facts, year) => year >= DRIVES.bus.electric.year && facts.buses >= 2 && facts.cleanBuses < 0.5,
    cleanTech: (facts, year) => year >= DRIVES.bus.electric.year,
    riders: (facts) => facts.riders > 0,
    trainStation: (facts) => facts.trainStation,
    unhappyStaff: (facts) => facts.vehicles > 0 && facts.morale < MORALE.strike,
    unsafeDrivers: (facts) => facts.vehicles > 0 && facts.safety < 0.5,
    friendlyStaff: (facts) => facts.vehicles > 0 && facts.friendliness > 0.65,
    rudeStaff: (facts) => facts.vehicles > 0 && facts.friendliness < 0.4,
    noSecurity: (facts) => facts.lines >= 2 && facts.security === 0,
    tooMuchSecurity: (facts) => facts.security >= 3,
    manyBans: (facts) => facts.bans >= MANY_BANS,
    electricVehicles: (facts) => facts.electric > 0,
};

// quest goals: the fact that is looked at, and whether it has to go down instead of up
const GOALS = {
    noisy: {atMost: true},
    price: {atMost: true},
    cleanBuses: {},
    riders: {},
    satisfaction: {},
    steam: {},
    stops: {},
    parks: {},
    staff: {},
};

/**
 * Rolls the event of a slot. Same seed and slot give the same result for the same city.
 *
 * @param {number} seed - Seed of the city.
 * @param {number} slot
 * @param {Object} facts - See cityFacts.
 * @param {number} year
 * @param {Set<string>} [recent] - Kinds that came a short time ago, they don't come again so soon.
 * @returns {{kind: string, params: Object}|null}
 */
export function rollEvent(seed, slot, facts, year, recent = new Set()) {
    if (slot < EVENT_GRACE_SLOTS) return null;
    const random = createRandom(Math.imul(seed, 31) + slot * 104729);
    if (random() >= EVENT_CHANCE) return null;
    const kinds = Object.keys(EVENTS).filter((kind) => {
        if (recent.has(kind) || EVENTS[kind].weight === 0) return false;
        const requires = EVENTS[kind].requires;
        return requires == null || REQUIREMENTS[requires](facts, year);
    });
    if (kinds.length === 0) return null;
    let roll = random() * kinds.reduce((sum, kind) => sum + EVENTS[kind].weight, 0);
    const kind = kinds.find((k) => (roll -= EVENTS[k].weight) < 0) ?? kinds.at(-1);
    const params = kind === "state_visit" ? {country: pick(random, VISITORS)} : {};
    return {kind, params};
}

/**
 * Creates an event that starts now: how long it lasts and the quest with its target from the facts.
 *
 * @returns {{kind: string, params: Object, starts_at: number, ends_at: number, money: number, quest: Object|null}}
 */
export function createEvent({kind, params}, facts, now) {
    const entry = EVENTS[kind];
    let quest = null;
    if (entry.quest != null) {
        const {
            goal,
            target,
            share,
            growth,
            plus = 0,
            minutes,
            reward = 0,
            penalty = 0,
            endsEvent = false,
        } = entry.quest;
        let value = target;
        if (share != null) value = Math.floor(facts[goal] * share);
        // at least `plus` more than there is now
        if (growth != null) value = Math.max(Math.ceil(facts[goal] * growth), facts[goal] + plus);
        quest = {goal, target: value, deadline: now + minutes * MINUTE, reward, penalty, endsEvent, state: "open"};
    }
    return {
        kind,
        params,
        starts_at: now,
        ends_at: now + entry.minutes * MINUTE,
        money: entry.money ?? 0,
        quest,
    };
}

/**
 * State of a quest: reached, failed after the deadline or still open.
 *
 * @returns {"done"|"failed"|"open"}
 */
export function questState(quest, facts, now) {
    if (quest.state !== "open") return quest.state;
    const value = facts[quest.goal];
    const reached = GOALS[quest.goal].atMost ? value <= quest.target : value >= quest.target;
    if (reached) return "done";
    return now > quest.deadline ? "failed" : "open";
}

/**
 * Effects of the events that run at a point in time. News about new technology has no effects.
 *
 * @param {{kind: string, starts_at: number, ends_at: number}[]} events
 * @param {number} time
 * @returns {Object[]}
 */
export function activeEffects(events, time) {
    // answers to the newspaper carry their own effects
    return events
        .filter((event) => event.starts_at <= time && time < event.ends_at)
        .flatMap((event) => EVENTS[event.kind]?.effects ?? event.params?.effects ?? []);
}
