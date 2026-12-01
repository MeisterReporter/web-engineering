import {describe, expect, it} from "vitest";
import {EVENTS, START_YEAR} from "./balancing.js";
import {effectBonus, effectFactor} from "./effects.js";
import {activeEffects, cityFacts, createEvent, eventSlot, questState, rollEvent} from "./events.js";
import {catalogDesign} from "./vehicles.js";

const MINUTE = 60000;
const facts = {
    lines: 2,
    vehicles: 4,
    noisy: 4,
    buses: 4,
    cleanBuses: 0,
    price: 1.5,
    steam: 0,
    riders: 300,
    satisfaction: 0.5,
    trainStation: true,
};

describe("events", () => {
    it("rolls the same event for the same slot", () => {
        const rolls = [];
        for (let slot = 0; slot < 40; slot++) rolls.push(rollEvent(7, slot, facts, 2030));
        expect(rolls[0]).toBe(null);
        expect(rolls.filter((r) => r != null).length).toBeGreaterThan(10);
        for (let slot = 0; slot < 40; slot++) expect(rollEvent(7, slot, facts, 2030)).toEqual(rolls[slot]);
        for (const roll of rolls.filter((r) => r != null)) expect(EVENTS[roll.kind]).toBeDefined();
    });

    it("only rolls events that fit the city", () => {
        const empty = {...facts, lines: 0, vehicles: 0, noisy: 0, buses: 0, price: 0, riders: 0, trainStation: false};
        for (let slot = 1; slot < 200; slot++) {
            const roll = rollEvent(3, slot, empty, START_YEAR);
            if (roll == null) continue;
            expect(EVENTS[roll.kind].requires).toBeUndefined();
        }
    });

    it("doesn't roll a kind again that came a short time ago", () => {
        let slot = 1;
        while (rollEvent(7, slot, facts, 2030) == null) slot++;
        const kind = rollEvent(7, slot, facts, 2030).kind;
        expect(rollEvent(7, slot, facts, 2030, new Set([kind]))?.kind).not.toBe(kind);
        const others = new Set(Object.keys(EVENTS).filter((k) => k !== "riot"));
        for (let s = 1; s < 60; s++) {
            const roll = rollEvent(7, s, facts, 2030, others);
            if (roll != null) expect(roll.kind).toBe("riot");
        }
        expect(rollEvent(7, slot, facts, 2030, new Set(Object.keys(EVENTS)))).toBe(null);
    });

    it("sets the quest target from the city", () => {
        const now = 1000;
        const protest = createEvent({kind: "noise_protest", params: {}}, facts, now);
        expect(protest.quest.target).toBe(2);
        expect(protest.ends_at).toBe(now + EVENTS.noise_protest.minutes * MINUTE);
        const investor = createEvent({kind: "growth_investor", params: {}}, facts, now);
        expect(investor.quest.target).toBe(390);

        expect(questState(protest.quest, facts, now)).toBe("open");
        expect(questState(protest.quest, {...facts, noisy: 2}, now)).toBe("done");
        expect(questState(protest.quest, facts, protest.quest.deadline + 1)).toBe("failed");
        expect(questState(investor.quest, {...facts, riders: 400}, now)).toBe("done");
        expect(createEvent({kind: "investor", params: {}}, facts, now).money).toBe(EVENTS.investor.money);
    });

    it("applies the effects only while the event runs", () => {
        const event = createEvent({kind: "oil_crisis", params: {}}, facts, 0);
        expect(activeEffects([event], 10)).toHaveLength(2);
        expect(activeEffects([event], event.ends_at)).toHaveLength(0);
        expect(activeEffects([{kind: "tech", starts_at: 0, ends_at: 0}], 0)).toHaveLength(0);

        const effects = activeEffects([event], 10);
        expect(effectFactor(effects, "energy", {energy: "diesel"})).toBe(1.7);
        expect(effectFactor(effects, "energy", {energy: "power"})).toBe(1);
        const heat = activeEffects([createEvent({kind: "heatwave", params: {}}, facts, 0)], 1);
        expect(effectBonus(heat, "satisfaction", {ac: false})).toBeLessThan(0);
        expect(effectBonus(heat, "satisfaction", {ac: true})).toBe(0);
    });

    it("counts slots and looks at the vehicles of the city", () => {
        expect(eventSlot(0, 29 * MINUTE)).toBe(0);
        expect(eventSlot(0, 61 * MINUTE)).toBe(2);
        const diesel = {design: catalogDesign("catalog:citara"), cars: 1};
        const electric = {design: catalogDesign("catalog:urbina"), cars: 1};
        const steam = {design: catalogDesign("catalog:br01"), cars: 3};
        const known = cityFacts(
            {objects: [], vehicles: [diesel, electric, steam], lines: [{type: "bus", price: 5}]},
            {riders: 10, satisfaction: null},
        );
        expect(known).toMatchObject({vehicles: 3, noisy: 2, buses: 2, cleanBuses: 0.5, price: 2, steam: 1});
        expect(known.satisfaction).toBe(0);
    });
});
