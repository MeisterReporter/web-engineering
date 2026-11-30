import {describe, expect, it} from "vitest";
import {MANUFACTURERS, TENDER_OFFERS, VEHICLE_CATALOG, VEHICLES} from "./balancing.js";
import {
    assembleVehicle,
    catalogDesign,
    catalogDesigns,
    checkWishes,
    clampCars,
    generateOffers,
    partNames,
    vehicleCapacity,
    vehiclePrice,
    vehicleStats,
} from "./vehicles.js";

const wishes = {capacity: 120, doubleDecker: true, maxSpeed: 90, consumption: 0.4, price: 3000};

describe("vehicles", () => {
    it("has a catalog with known manufacturers and parts", () => {
        const parts = new Set(partNames());
        for (const design of catalogDesigns()) {
            expect(MANUFACTURERS[design.manufacturer].types).toContain(design.type);
            for (const unit of assembleVehicle(design, 3)) {
                for (const part of unit.parts) expect(parts.has(part.name), part.name).toBe(true);
            }
        }
        expect(catalogDesign("catalog:nope")).toBe(null);
        expect(catalogDesigns()).toHaveLength(Object.keys(VEHICLE_CATALOG).length);
    });

    it("builds trains from cars and charges every extra car", () => {
        const train = catalogDesign("catalog:desira");
        expect(assembleVehicle(train, 4)).toHaveLength(4);
        expect(clampCars(train, 99)).toBe(VEHICLES.train.cars.max);
        expect(clampCars(train, 0)).toBe(VEHICLES.train.cars.min);
        expect(vehicleCapacity(train, 4)).toBe(2 * vehicleCapacity(train, 2));
        expect(vehiclePrice(train, 4)).toBeGreaterThan(vehiclePrice(train, 2));
        expect(vehiclePrice(catalogDesign("catalog:citara"), 5)).toBe(VEHICLE_CATALOG.citara.price);
    });

    it("gives double deckers more seats", () => {
        const envira = catalogDesign("catalog:envira");
        const citara = catalogDesign("catalog:citara");
        expect(vehicleCapacity(envira)).toBeGreaterThan(vehicleCapacity(citara));
        expect(vehicleStats(citara).speed).toBeGreaterThan(0);
    });

    it("checks the wishes of a tender", () => {
        expect(checkWishes("bus", wishes)).toBe(null);
        expect(checkWishes("bus", {...wishes, maxSpeed: 500})).toBe("invalid_wishes");
        expect(checkWishes("plane", {capacity: 100, maxSpeed: 700, consumption: 4, price: 20000})).toBe(null);
        expect(
            checkWishes("plane", {capacity: 100, doubleDecker: true, maxSpeed: 700, consumption: 4, price: 2e4}),
        ).toBe("invalid_wishes");
        expect(checkWishes("boat", wishes)).toBe("invalid_request");
    });

    it("makes different offers that follow the wishes, the same for the same seed", () => {
        const offers = generateOffers({type: "bus", wishes, seed: 42});
        expect(offers).toEqual(generateOffers({type: "bus", wishes, seed: 42}));
        expect(offers).toHaveLength(TENDER_OFFERS);
        expect(new Set(offers.map((o) => o.manufacturer)).size).toBe(TENDER_OFFERS);
        for (const offer of offers) {
            expect(offer.layout.doubleDecker).toBe(true);
            expect(Math.abs(vehicleCapacity(offer) - wishes.capacity)).toBeLessThan(40);
            expect(Math.abs(offer.maxSpeed - wishes.maxSpeed)).toBeLessThan(20);
            expect(offer.name.length).toBeGreaterThan(0);
        }
        const other = generateOffers({type: "bus", wishes, seed: 43});
        expect(other).not.toEqual(offers);
    });

    it("designs propeller planes for slow wishes", () => {
        const offers = generateOffers({
            type: "plane",
            wishes: {capacity: 70, maxSpeed: 480, consumption: 2.5, price: 15000},
            seed: 1,
        });
        for (const offer of offers) {
            expect(offer.layout.engine).toBe("prop");
            expect(offer.layout.fuselage).toBe(1);
        }
    });
});
