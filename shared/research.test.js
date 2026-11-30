import {describe, expect, it} from "vitest";
import {RESEARCH, START_YEAR} from "./balancing.js";
import {
    labBonus,
    labDesign,
    labOptions,
    labProblem,
    researchDuration,
    researchProblem,
    researchState,
    unitCost,
} from "./research.js";
import {defaultLayout, vehicleStats} from "./vehicles.js";

const YEAR = START_YEAR + 10;

describe("research", () => {
    it("knows what is done and what still runs", () => {
        const state = researchState(
            [
                {tech: "bus_body", ready_at: 100},
                {tech: "rail_body", ready_at: 300},
            ],
            200,
        );
        expect([...state.done]).toEqual(["bus_body"]);
        expect(state.running.map((r) => r.tech)).toEqual(["rail_body"]);
        expect(researchProblem("bus_styling", state, 2)).toBe(null);
        expect(researchProblem("bus_styling", state, 1)).toBe("lab_busy");
        expect(researchProblem("double_deck", state, 2)).toBe("requires_research");
        expect(researchProblem("bus_body", state, 2)).toBe("already_researched");
        expect(researchProblem("teleporter", state, 2)).toBe("invalid_request");
    });

    it("only needs known techs and is faster in a bigger lab", () => {
        for (const entry of Object.values(RESEARCH)) {
            for (const required of entry.requires) expect(RESEARCH[required]).toBeDefined();
        }
        expect(researchDuration("bus_body", 3)).toBeLessThan(researchDuration("bus_body", 1));
    });

    it("lets the lab use only researched parts and drives", () => {
        const none = new Set();
        expect(labOptions("bus", none).front).toEqual([]);
        const done = new Set(["bus_body"]);
        expect(labOptions("bus", done).front).toEqual([1]);
        const draft = {type: "bus", drive: "diesel", layout: {...defaultLayout("bus"), front: 1}};
        expect(labProblem(draft, done, YEAR)).toBe(null);
        expect(labProblem({...draft, layout: {...draft.layout, front: 2}}, done, YEAR)).toBe("requires_research");
        expect(labProblem({...draft, drive: "electric"}, done, YEAR)).toBe("requires_research");
        expect(labProblem(draft, none, YEAR)).toBe("requires_research");
        expect(labProblem({...draft, layout: {segments: ""}}, done, YEAR)).toBe("invalid_layout");
    });

    it("makes own vehicles cheaper with every one that is built, down to the material", () => {
        const done = new Set(["bus_body"]);
        const draft = {name: "Test", type: "bus", drive: "diesel", layout: {...defaultLayout("bus"), front: 1}};
        const design = labDesign(draft, done, YEAR);
        expect(design.own).toBe(true);
        expect(unitCost(design, 0)).toBe(design.firstCost);
        expect(unitCost(design, 10)).toBeLessThan(unitCost(design, 1));
        expect(unitCost(design, 100000)).toBeGreaterThanOrEqual(design.material);
        // the stats of the game work with it like with every other design
        expect(vehicleStats(design).capacity).toBeGreaterThan(0);

        const better = labDesign(draft, new Set(["bus_body", "efficient_engine", "lean_production"]), YEAR);
        expect(better.consumption).toBeLessThan(design.consumption);
        expect(better.material).toBeLessThan(design.material);
        expect(labBonus(new Set(["aerodynamics"])).speed).toBeGreaterThan(0);
    });
});
