import fs from "fs";
import {describe, expect, it} from "vitest";
import {MANUFACTURERS, TENDER_OFFERS, VEHICLE_CATALOG, VEHICLES} from "./balancing.js";
import {
    assembleVehicle,
    catalogDesign,
    catalogDesigns,
    checkLayout,
    checkWishes,
    defaultLayout,
    clampCars,
    generateOffers,
    partNames,
    vehicleCapacity,
    vehiclePrice,
    vehicleStats,
} from "./vehicles.js";

const layout = {front: 2, rear: 1, segments: "rwdwwwrwd", roof: {3: "ac"}, doubleDecker: true};
const wishes = {layout, maxSpeed: 90, consumption: 0.4, price: 3000};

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
        expect(checkWishes("bus", {...wishes, layout: {...layout, segments: "www"}})).toBe("invalid_wishes");
        expect(checkWishes("bus", {...wishes, layout: {...layout, segments: "wwwwwww"}})).toBe("invalid_wishes");
        expect(checkWishes("bus", {...wishes, layout: {...layout, roof: {40: "ac"}}})).toBe("invalid_wishes");
        const plane = {layout: defaultLayout("plane"), maxSpeed: 700, consumption: 4, price: 20000};
        expect(checkWishes("plane", plane)).toBe(null);
        expect(checkWishes("plane", {...plane, layout: {...plane.layout, engine: "rocket"}})).toBe("invalid_wishes");
        expect(checkWishes("boat", wishes)).toBe("invalid_request");
        for (const type of ["bus", "train", "plane"]) expect(checkLayout(type, defaultLayout(type))).toBe(true);
    });

    it("makes offers with the wished layout, the manufacturer adds its own shape", () => {
        const offers = generateOffers({type: "bus", wishes, seed: 42});
        expect(offers).toEqual(generateOffers({type: "bus", wishes, seed: 42}));
        expect(offers).toHaveLength(TENDER_OFFERS);
        expect(new Set(offers.map((o) => o.manufacturer)).size).toBe(TENDER_OFFERS);
        for (const offer of offers) {
            expect(offer.layout.segments).toBe(layout.segments);
            expect(offer.layout.doubleDecker).toBe(true);
            expect(vehicleCapacity(offer)).toBe(vehicleCapacity({type: "bus", layout}));
            expect(Math.abs(offer.maxSpeed - wishes.maxSpeed)).toBeLessThan(20);
            const parts = assembleVehicle(offer)[0].parts.map((p) => p.name);
            expect(parts).toContain(`bus_sig_${offer.manufacturer}_front`);
        }
        expect(generateOffers({type: "bus", wishes, seed: 43})).not.toEqual(offers);
    });

    it("has a model file for every part", () => {
        for (const name of partNames()) {
            expect(fs.existsSync(new URL(`../frontend/public/models/${name}.glb`, import.meta.url)), name).toBe(true);
        }
    });

    it("gives the parts roles for the tender editor", () => {
        const parts = assembleVehicle({type: "bus", layout})[0].parts;
        expect(parts.filter((p) => p.role === "segment")).toHaveLength(layout.segments.length);
        expect(parts.find((p) => p.role === "roof").index).toBe(3);
        expect(parts.some((p) => p.role === "signature")).toBe(false);
    });

    it("still answers old tenders without a layout", () => {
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
