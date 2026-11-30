import fs from "fs";
import {describe, expect, it} from "vitest";
import {DRIVES, MANUFACTURERS, START_YEAR, TENDER_OFFERS, VEHICLE_CATALOG, VEHICLES} from "./balancing.js";
import {
    assembleVehicle,
    catalogDesign,
    catalogDesigns,
    checkLayout,
    checkWishes,
    defaultLayout,
    clampCars,
    designAvailable,
    efficiencyClass,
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
            expect(MANUFACTURERS[design.manufacturer].drives).toContain(design.drive);
            expect(checkLayout(design.type, {doubleDecker: false, ...design.layout}, design.drive)).toBe(true);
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

    it("only takes tenders for drives that exist in the year", () => {
        const train = {drive: "maglev", layout: defaultLayout("train"), maxSpeed: 400, consumption: 30, price: 30000};
        expect(checkWishes("train", train, START_YEAR)).toBe("drive_unavailable");
        expect(checkWishes("train", train, DRIVES.train.maglev.year)).toBe(null);
        expect(checkWishes("train", {...train, layout: {...train.layout, doubleDecker: true}}, 2030)).toBe(
            "invalid_wishes",
        );
        const plane = {drive: "electric", layout: defaultLayout("plane", "electric"), maxSpeed: 400, consumption: 10};
        expect(checkWishes("plane", {...plane, price: 20000}, 2030)).toBe(null);
        const big = {...plane, price: 20000, layout: {...plane.layout, fuselage: 3}};
        expect(checkWishes("plane", big, 2030)).toBe("drive_unavailable");
        expect(checkWishes("plane", big, 2050)).toBe(null);
        const jet = {...plane, price: 20000, layout: {...plane.layout, engine: "jet"}};
        expect(checkWishes("plane", jet, 2050)).toBe("invalid_wishes");
    });

    it("shows the drive with its own parts", () => {
        const names = (design, cars = 1) => assembleVehicle(design, cars).flatMap((u) => u.parts.map((p) => p.name));
        expect(names(catalogDesign("catalog:citara"))).toContain("bus_drive_exhaust");
        expect(names(catalogDesign("catalog:urbina"))).toContain("bus_roof_battery");
        expect(names(catalogDesign("catalog:urbina"))).not.toContain("bus_drive_exhaust");
        expect(names(catalogDesign("catalog:desira"), 2)).toContain("train_roof_pantograph");
        expect(names(catalogDesign("catalog:coradio"), 2)).toContain("train_drive_diesel");

        const steam = catalogDesign("catalog:br01");
        expect(names(steam, 3)).toEqual(["train_steam_loco", "train_coach", "train_coach"]);
        // the locomotive has no seats
        expect(vehicleCapacity(steam, 3)).toBe(vehicleCapacity(catalogDesign("catalog:desira"), 2));
        expect(names(catalogDesign("catalog:transrabid"), 3)).toEqual([
            "train_maglev_cab",
            "train_maglev_car",
            "train_maglev_cab",
        ]);
        expect(names(catalogDesign("catalog:zero_h"))).toContain("plane_drive_h2");
        expect(names(catalogDesign("catalog:energio"))).toContain("plane_engine_eprop");
    });

    it("rates the efficiency and puts new vehicles on the market later", () => {
        const diesel = catalogDesign("catalog:citara");
        const electric = catalogDesign("catalog:urbina");
        const classes = ["A+", "A", "B", "C", "D", "E"];
        expect(classes.indexOf(efficiencyClass(electric))).toBeLessThan(classes.indexOf(efficiencyClass(diesel)));
        // diesel gets more expensive over the years
        expect(classes.indexOf(efficiencyClass(diesel, 2050))).toBeGreaterThan(
            classes.indexOf(efficiencyClass(diesel)),
        );
        expect(designAvailable(diesel, START_YEAR)).toBe(true);
        expect(designAvailable(electric, START_YEAR)).toBe(false);
        expect(designAvailable(electric, electric.year)).toBe(true);
        expect(vehicleStats(electric).emissions).toBe(0);
        expect(vehicleStats(diesel).noise).toBeGreaterThan(vehicleStats(electric).noise);
    });

    it("asks only manufacturers that build the drive", () => {
        const wishesSteam = {
            drive: "steam",
            layout: defaultLayout("train"),
            maxSpeed: 100,
            consumption: 18,
            price: 4000,
        };
        const offers = generateOffers({type: "train", wishes: {...wishesSteam, year: 2010}, seed: 5});
        expect(offers.map((o) => o.manufacturer)).toEqual(["henschell"]);
        expect(offers[0]).toMatchObject({drive: "steam", year: 2010});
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
