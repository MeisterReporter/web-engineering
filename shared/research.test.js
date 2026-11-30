import {describe, expect, it} from "vitest";
import {RESEARCH, START_YEAR} from "./balancing.js";
import {starterParts} from "./parts.js";
import {
    labBonus,
    labDesign,
    labOptions,
    labProblem,
    researchDuration,
    researchProblem,
    researchState,
    unitCost,
    unlockingTech,
} from "./research.js";
import {vehicleStats} from "./vehicles.js";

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
        expect(unlockingTech("bus", "bus_cab_3")).toBe("bus_styling");
        expect(unlockingTech("bus", "stacking")).toBe("double_deck");
    });

    it("lets the lab use only researched parts", () => {
        const draft = {type: "bus", parts: starterParts("bus")};
        expect(labOptions("bus", new Set()).parts.size).toBe(0);
        expect(labProblem(draft, new Set(["bus_body"]), YEAR)).toBe(null);
        expect(labProblem(draft, new Set(), YEAR)).toBe("requires_research");
        const styled = {
            ...draft,
            parts: draft.parts.map((p) => (p.part === "bus_cab_1" ? {...p, part: "bus_cab_3"} : p)),
        };
        expect(labProblem(styled, new Set(["bus_body"]), YEAR)).toBe("requires_research");
        expect(labProblem({type: "bus", parts: []}, new Set(["bus_body"]), YEAR)).toBe("invalid_layout");
    });

    it("makes own vehicles cheaper with every one that is built, down to the material", () => {
        const draft = {name: "Test", type: "bus", parts: starterParts("bus")};
        const design = labDesign(draft, new Set(["bus_body"]), YEAR);
        expect(design.own).toBe(true);
        expect(design.drive).toBe("diesel");
        expect(unitCost(design, 0)).toBe(design.firstCost);
        expect(unitCost(design, 10)).toBeLessThan(unitCost(design, 1));
        expect(unitCost(design, 100000)).toBeGreaterThanOrEqual(design.material);
        expect(vehicleStats(design).capacity).toBeGreaterThan(0);

        const better = labDesign(draft, new Set(["bus_body", "efficient_engine", "lean_production"]), YEAR);
        expect(better.consumption).toBeLessThan(design.consumption);
        expect(better.material).toBeLessThan(design.material);
        expect(labBonus(new Set(["aerodynamics"])).speed).toBeGreaterThan(0);
    });
});
