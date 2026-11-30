import {describe, expect, it} from "vitest";
import {BASE_FUEL, BUILDINGS} from "./balancing.js";
import {checkEnergy, energyBalance, vehicleNeed} from "./energy.js";
import {catalogDesign} from "./vehicles.js";

const make = (type, x, y, level = 1) => ({type, x, y, rot: 0, level});

describe("energy", () => {
    it("adds up the power of the plants and the use of the buildings", () => {
        const balance = energyBalance([make("power_plant", 0, 0), make("residential", 5, 5)], []);
        expect(balance.power.usable).toBe(BUILDINGS.power_plant.production);
        expect(balance.power.demand).toBe(BUILDINGS.residential.powerUse);
        expect(balance.ratio.power).toBe(1);
    });

    it("needs storage to use all of the wind", () => {
        // two turbines, a line and a substation in one row
        const wind = [
            make("wind_turbine", 0, 0),
            make("wind_turbine", 1, 0),
            make("power_line", 2, 0),
            make("substation", 3, 0),
        ];
        const without = energyBalance(wind, []);
        const full = BUILDINGS.wind_turbine.production * 2;
        expect(without.power.usable).toBeCloseTo(full * BUILDINGS.wind_turbine.reliability);
        const stored = energyBalance([...wind, make("battery_storage", 4, 0)], []);
        expect(stored.power.usable).toBeGreaterThan(without.power.usable);
        expect(stored.power.usable).toBeLessThanOrEqual(full);
        // storage far away from the grid doesn't help
        expect(energyBalance([...wind, make("battery_storage", 20, 20)], []).power.usable).toBe(without.power.usable);
    });

    it("only counts plants that reach a substation", () => {
        const alone = energyBalance([make("wind_turbine", 0, 0)], []);
        expect(alone.power.usable).toBe(0);
        expect(alone.power.unconnected).toBe(BUILDINGS.wind_turbine.production);
    });

    it("counts the fuel places and leaves out vehicles in the depot", () => {
        const bus = {design: catalogDesign("catalog:citara"), cars: 1, line_id: 1};
        const buses = new Array(BASE_FUEL.diesel + 2).fill(bus);
        const short = energyBalance([], buses);
        expect(short.ratio.diesel).toBeCloseTo(BASE_FUEL.diesel / buses.length);
        expect(energyBalance([make("fuel_depot", 0, 0)], buses).ratio.diesel).toBe(1);
        expect(
            energyBalance(
                [],
                buses.map((b) => ({...b, line_id: null})),
            ).fuel.diesel.demand,
        ).toBe(0);
        expect(checkEnergy([], buses.slice(0, BASE_FUEL.diesel - 1), bus)).toBe(null);
        expect(checkEnergy([], buses.slice(0, BASE_FUEL.diesel), bus)).toBe("no_fuel");
    });

    it("lets electric vehicles use power, trains per car", () => {
        const train = catalogDesign("catalog:desira");
        expect(vehicleNeed(train, 4).amount).toBe(2 * vehicleNeed(train, 2).amount);
        expect(vehicleNeed(catalogDesign("catalog:br01"), 3)).toEqual({energy: "coal", amount: 1});
        const tram = {design: catalogDesign("catalog:urbina"), cars: 1};
        expect(checkEnergy([], [], tram)).toBe("no_power");
        expect(checkEnergy([make("power_plant", 0, 0)], [], tram)).toBe(null);
    });
});
