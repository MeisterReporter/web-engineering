import {POLITICIANS, PARTIES, POLITICS, PROMISES} from "./balancing.js";
import {createRandom, pick} from "./random.js";
import {createPerson} from "./staff.js";

const MINUTE = 60 * 1000;

/**
 * The politicians of a city: always the same for the same city. greed: how much money impresses them.
 *
 * @returns {{index: number, name: string, party: string, look: Object, greed: number}[]}
 */
export function cityPoliticians(seed) {
    const random = createRandom(Math.imul(seed, 97) + 11);
    return Array.from({length: POLITICIANS}, (_, index) => {
        const {name, look} = createPerson(random, "reception");
        return {index, name, party: pick(random, PARTIES), look, greed: Math.round(random() * 100) / 100};
    });
}

/**
 * How much a politician likes the company now: it fades over time.
 *
 * @param {{favor: number, updated_at: number}|undefined} row
 */
export function favorNow(row, now) {
    if (row == null) return 0;
    return row.favor * (1 - POLITICS.fade) ** Math.max((now - row.updated_at) / MINUTE, 0);
}

/**
 * Number of politicians on the side of the company, with the majority it can make laws.
 */
export function influence(favors) {
    return favors.filter((favor) => favor >= POLITICS.friend).length;
}

/** Whether the politicians talk to the company: only to a big enough one. */
export function politicsOpen(staffCount) {
    return staffCount >= POLITICS.minStaff;
}

export function majority() {
    return Math.ceil(POLITICIANS / 2);
}

/**
 * What a donation or a gift costs: greedy politicians want more money.
 */
export function bribeCost(action, politician) {
    return Math.round(POLITICS[action].cost * (1 + politician.greed));
}

/**
 * The quest of a promise: something the city has to reach in time, from what it has now.
 *
 * @param {() => number} random
 * @param {Object} facts - See cityFacts.
 */
export function promiseQuest(random, facts) {
    const {goal, growth, plus = 1, target} = pick(random, PROMISES);
    const now = facts[goal] ?? 0;
    // always more than there is now, a promise that is kept already is none
    if (target != null) return {goal, target: Math.min(Math.max(target, Math.round((now + 0.05) * 100) / 100), 1)};
    return {goal, target: Math.max(Math.ceil(now * (growth ?? 1)), now + plus)};
}
