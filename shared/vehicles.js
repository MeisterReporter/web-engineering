import {
    BUS_SEGMENT_CAPACITY,
    BUS_SEGMENTS,
    DOUBLE_DECK_FACTOR,
    MANUFACTURERS,
    PLANE_CAPACITY,
    TENDER_LIMITS,
    TENDER_OFFERS,
    TENDER_VARIATION,
    TRAIN_CAR_CAPACITY,
    VEHICLE_CATALOG,
    VEHICLE_UPKEEP_SHARE,
    VEHICLES,
} from "./balancing.js";
import {createRandom, pick, randomInt} from "./random.js";

// Sizes of the model parts (see the blender models), in cells. Vehicles look along +y.
const BUS_SEGMENT = 0.08;
const BUS_FRONT = 0.06;
const BUS_REAR = 0.05;
const BUS_ROOF = {single: 0.295, double: 0.465};
const TRAIN_CAR = 0.9;
const TRAIN_GAP = 0.03;
const TRAIN_ROOF = {single: 0.31, double: 0.44};
const PLANE_FUSELAGE = {1: 1.0, 2: 1.3, 3: 1.6};
const PLANE_Z = 0.12;
// where the winglets sit, relative to the wing center
const PLANE_WING_TIPS = {1: {x: 0.85, y: -0.24, z: PLANE_Z - 0.035}, 2: {x: 0.95, y: 0, z: PLANE_Z + 0.105}};
const SEGMENT_PARTS = {w: "window", d: "door", r: "wheel"};
const SIGNATURE_PARTS = {bus: ["front", "roof", "back"], train: ["front"], plane: ["nose", "tip"]};

/**
 * @typedef {Object} Design
 * @property {string} id - "catalog:<key>" or "custom:<id>".
 * @property {string} type - bus, train or plane.
 * @property {string} manufacturer - Key of MANUFACTURERS.
 * @property {string} name
 * @property {number} maxSpeed - km/h.
 * @property {number} consumption - Per km (bus: l, train: kWh, plane: kg).
 * @property {number} price - For the minimum number of cars.
 * @property {Object} layout - Which parts are used, depends on the type.
 */

/**
 * @typedef {Object} PartPlacement
 * @property {string} name - Model name.
 * @property {string} role - What the part is (front, rear, segment, roof, cab, car, fuselage, nose, tail, wing,
 *           engine, fin, signature), used by the tender editor.
 * @property {number} [index] - Segment index for segments and roof parts.
 * @property {number} x
 * @property {number} y - Along the vehicle, + is the front.
 * @property {number} z - Height.
 * @property {number} rot - Rotation around the vertical axis.
 */

/**
 * Designs that every player can buy.
 *
 * @returns {Design[]}
 */
export function catalogDesigns() {
    return Object.entries(VEHICLE_CATALOG).map(([key, design]) => ({id: `catalog:${key}`, ...design}));
}

export function catalogDesign(id) {
    const key = id.startsWith("catalog:") ? id.slice(8) : null;
    if (key == null || VEHICLE_CATALOG[key] == null) return null;
    return {id, ...VEHICLE_CATALOG[key]};
}

export function defaultColors(design) {
    return [...MANUFACTURERS[design.manufacturer].colors];
}

/**
 * Allowed number of cars, only trains can have more than one.
 */
export function clampCars(design, cars) {
    const {min, max} = VEHICLES[design.type].cars;
    return Math.min(Math.max(Math.round(Number(cars) || min), min), max);
}

/**
 * Seats of one vehicle with the given number of cars.
 */
export function vehicleCapacity(design, cars = 1) {
    const layout = design.layout;
    if (design.type === "bus") {
        let seats = 0;
        for (const segment of layout.segments) seats += BUS_SEGMENT_CAPACITY[segment];
        return Math.round(seats * (layout.doubleDecker ? DOUBLE_DECK_FACTOR : 1));
    }
    if (design.type === "train") {
        return clampCars(design, cars) * TRAIN_CAR_CAPACITY[layout.doubleDecker ? "double" : "single"];
    }
    return PLANE_CAPACITY[layout.fuselage];
}

/**
 * Seats of one car of a train, for buses and planes the seats of the vehicle. Used for prices.
 */
export function seatsPerCar(design) {
    const cars = VEHICLES[design.type].cars.min;
    return vehicleCapacity(design, cars) / cars;
}

/**
 * Price of a vehicle, every train car above the minimum costs extra.
 */
export function vehiclePrice(design, cars = 1) {
    const type = VEHICLES[design.type];
    const extraCars = clampCars(design, cars) - type.cars.min;
    return Math.round(design.price * (1 + extraCars * (type.carPrice ?? 0)));
}

/**
 * Values of a vehicle as used by the simulation and the economy.
 *
 * @param {Design} design
 * @param {number} cars
 * @returns {{capacity: number, speed: number, price: number, upkeep: number, consumption: number}}
 *          speed in cells per second, upkeep per minute.
 */
export function vehicleStats(design, cars = 1) {
    const price = vehiclePrice(design, cars);
    const carFactor = design.type === "train" ? clampCars(design, cars) / VEHICLES.train.cars.min : 1;
    return {
        capacity: vehicleCapacity(design, cars),
        speed: design.maxSpeed * VEHICLES[design.type].speedScale,
        price,
        upkeep: price * VEHICLE_UPKEEP_SHARE,
        consumption: design.consumption * carFactor,
    };
}

/**
 * Price for a design with the given values, used for the offers of tenders.
 */
export function designPrice(type, {capacity, maxSpeed, consumption}, manufacturer) {
    const ref = VEHICLES[type];
    const price =
        ref.basePrice *
        (capacity / ref.refCapacity) ** 0.8 *
        (maxSpeed / ref.refSpeed) ** 1.1 *
        (ref.refConsumption / consumption) ** 0.4 *
        MANUFACTURERS[manufacturer].priceFactor;
    return Math.round(price / 50) * 50;
}

function busParts(design) {
    const layout = design.layout;
    const deck = layout.doubleDecker ? "bus_dd" : "bus";
    const roofZ = layout.doubleDecker ? BUS_ROOF.double : BUS_ROOF.single;
    const length = BUS_REAR + layout.segments.length * BUS_SEGMENT + BUS_FRONT;
    const start = -length / 2;
    const parts = [{name: `${deck}_rear_${layout.rear}`, role: "rear", x: 0, y: start, z: 0, rot: 0}];
    [...layout.segments].forEach((segment, index) => {
        const y = start + BUS_REAR + index * BUS_SEGMENT;
        parts.push({name: `${deck}_seg_${SEGMENT_PARTS[segment]}`, role: "segment", index, x: 0, y, z: 0, rot: 0});
        const roof = layout.roof?.[index];
        if (roof != null) parts.push({name: `bus_roof_${roof}`, role: "roof", index, x: 0, y, z: roofZ, rot: 0});
    });
    parts.push({name: `${deck}_front_${layout.front}`, role: "front", x: 0, y: -start - BUS_FRONT, z: 0, rot: 0});
    const maker = design.manufacturer;
    if (maker != null) {
        parts.push({name: `bus_sig_${maker}_front`, role: "signature", x: 0, y: -start, z: 0, rot: 0});
        parts.push({name: `bus_sig_${maker}_roof`, role: "signature", x: 0, y: -start, z: roofZ, rot: 0});
        parts.push({name: `bus_sig_${maker}_back`, role: "signature", x: 0, y: start, z: roofZ, rot: 0});
    }
    const logos = [
        {x: 0, y: -0.02, z: roofZ + 0.002, size: 0.14, face: "up"},
        {x: 0.131, y: 0, z: 0.07, size: 0.055, face: "right"},
        {x: -0.131, y: 0, z: 0.07, size: 0.055, face: "left"},
    ];
    return [{parts, length, logos}];
}

function trainCars(design, cars) {
    const layout = design.layout;
    const suffix = layout.doubleDecker ? "_dd" : "";
    const roofZ = layout.doubleDecker ? TRAIN_ROOF.double : TRAIN_ROOF.single;
    const count = clampCars(design, cars);
    const maker = design.manufacturer;
    const units = [];
    for (let i = 0; i < count; i++) {
        const parts = [];
        // the first car has the front cab, the last one a cab looking backwards
        if (i === 0 || i === count - 1) {
            const rot = i === 0 ? 0 : Math.PI;
            const y = i === 0 ? -TRAIN_CAR / 2 : TRAIN_CAR / 2;
            parts.push({name: `train_cab${suffix}_${layout.front}`, role: "cab", x: 0, y, z: 0, rot});
            if (maker != null) {
                const tip = i === 0 ? TRAIN_CAR / 2 : -TRAIN_CAR / 2;
                parts.push({name: `train_sig_${maker}_front`, role: "signature", x: 0, y: tip, z: 0, rot});
            }
        } else {
            parts.push({name: `train_car${suffix}`, role: "car", x: 0, y: -TRAIN_CAR / 2, z: 0, rot: 0});
        }
        if (i % 2 === 0 && layout.roof != null) {
            parts.push({name: `train_roof_${layout.roof}`, role: "roof", x: 0, y: -0.12, z: roofZ, rot: 0});
        }
        const logos = [
            {x: 0.151, y: 0, z: 0.105, size: 0.05, face: "right"},
            {x: -0.151, y: 0, z: 0.105, size: 0.05, face: "left"},
        ];
        if (layout.roof == null || i % 2 === 1) {
            logos.push({x: 0, y: 0, z: roofZ + 0.002, size: 0.2, face: "up"});
        }
        units.push({parts, length: TRAIN_CAR + TRAIN_GAP, logos});
    }
    return units;
}

function planeParts(design) {
    const layout = design.layout;
    const length = PLANE_FUSELAGE[layout.fuselage];
    const start = -length / 2;
    const wingY = start + length * 0.5;
    const parts = [
        {name: `plane_fuselage_${layout.fuselage}`, role: "fuselage", x: 0, y: start, z: 0, rot: 0},
        {name: `plane_nose_${layout.nose}`, role: "nose", x: 0, y: start + length, z: 0, rot: 0},
        {name: "plane_tail", role: "tail", x: 0, y: start, z: 0, rot: 0},
        {name: `plane_wing_${layout.wing}`, role: "wing", x: 0, y: wingY, z: 0, rot: 0},
        {name: `plane_fin_${layout.fin}`, role: "fin", x: 0, y: start - 0.3, z: 0, rot: 0},
    ];
    const engineZ = layout.wing === 1 ? PLANE_Z - 0.1 : PLANE_Z + 0.08;
    const engineX = layout.wing === 1 ? 0.38 : 0.45;
    const tip = PLANE_WING_TIPS[layout.wing];
    for (const side of [-1, 1]) {
        parts.push({
            name: `plane_engine_${layout.engine}`,
            role: "engine",
            x: side * engineX,
            y: wingY,
            z: engineZ,
            rot: 0,
        });
        if (design.manufacturer != null) {
            parts.push({
                name: `plane_sig_${design.manufacturer}_tip`,
                role: "signature",
                x: side * tip.x,
                y: wingY + tip.y,
                z: tip.z,
                rot: 0,
            });
        }
    }
    if (design.manufacturer != null) {
        parts.push({
            name: `plane_sig_${design.manufacturer}_nose`,
            role: "signature",
            x: 0,
            y: start + length,
            z: 0,
            rot: 0,
        });
    }
    const logos = [
        {x: 0.017, y: start - 0.12, z: PLANE_Z + 0.22, size: 0.16, face: "right"},
        {x: -0.017, y: start - 0.12, z: PLANE_Z + 0.22, size: 0.16, face: "left"},
        {x: 0, y: start + length * 0.75, z: PLANE_Z + 0.1, size: 0.12, face: "up"},
    ];
    return [{parts, length: length + 0.6, logos}];
}

/**
 * Model parts of a vehicle. Trains consist of several units (cars) that follow each other,
 * buses and planes are one unit. Every unit is centered on its own origin.
 *
 * @param {Design} design
 * @param {number} [cars]
 * @returns {{parts: PartPlacement[], length: number, logos: Object[]}[]}
 */
export function assembleVehicle(design, cars = 1) {
    if (design.type === "bus") return busParts(design);
    if (design.type === "train") return trainCars(design, cars);
    return planeParts(design);
}

/**
 * Names of all part models, to load them before the vehicles are shown.
 */
export function partNames() {
    const names = new Set();
    for (const deck of ["bus", "bus_dd"]) {
        for (const part of Object.values(SEGMENT_PARTS)) names.add(`${deck}_seg_${part}`);
        for (const style of [1, 2, 3]) names.add(`${deck}_front_${style}`);
        for (const style of [1, 2]) names.add(`${deck}_rear_${style}`);
    }
    names.add("bus_roof_ac");
    names.add("bus_roof_battery");
    for (const suffix of ["", "_dd"]) {
        names.add(`train_car${suffix}`);
        for (const style of [1, 2, 3]) names.add(`train_cab${suffix}_${style}`);
    }
    names.add("train_roof_pantograph");
    names.add("train_roof_ac");
    for (const style of [1, 2, 3]) names.add(`plane_fuselage_${style}`);
    for (const name of ["plane_nose_1", "plane_nose_2", "plane_tail", "plane_wing_1", "plane_wing_2"]) {
        names.add(name);
    }
    for (const name of ["plane_engine_jet", "plane_engine_prop", "plane_fin_1", "plane_fin_2"]) names.add(name);
    for (const [key, maker] of Object.entries(MANUFACTURERS)) {
        for (const type of maker.types) {
            for (const part of SIGNATURE_PARTS[type]) names.add(`${type}_sig_${key}_${part}`);
        }
    }
    return [...names];
}

/**
 * Default layout for the tender editor.
 */
export function defaultLayout(type) {
    if (type === "bus") return {front: 1, rear: 1, segments: "rwdwwrwd", roof: {}, doubleDecker: false};
    if (type === "train") return {front: 1, roof: "pantograph", doubleDecker: false};
    return {fuselage: 2, nose: 1, wing: 1, engine: "jet", fin: 1};
}

const ONE_OF = (value, list) => list.includes(value);

/**
 * Checks a layout that the player put together in the tender editor.
 *
 * @returns {boolean}
 */
export function checkLayout(type, layout) {
    if (layout == null || typeof layout !== "object") return false;
    if (type === "bus") {
        const segments = layout.segments;
        if (typeof segments !== "string" || !/^[wdr]+$/.test(segments)) return false;
        if (segments.length < BUS_SEGMENTS[0] || segments.length > BUS_SEGMENTS[1]) return false;
        if (!segments.includes("d") || !segments.includes("r")) return false;
        const roof = layout.roof ?? {};
        const roofOk = Object.entries(roof).every(
            ([index, part]) => Number(index) < segments.length && ONE_OF(part, ["ac", "battery"]),
        );
        return (
            roofOk &&
            ONE_OF(layout.front, [1, 2, 3]) &&
            ONE_OF(layout.rear, [1, 2]) &&
            typeof layout.doubleDecker === "boolean"
        );
    }
    if (type === "train") {
        return (
            ONE_OF(layout.front, [1, 2, 3]) &&
            ONE_OF(layout.roof, ["pantograph", "ac", null]) &&
            typeof layout.doubleDecker === "boolean"
        );
    }
    if (type === "plane") {
        return (
            ONE_OF(layout.fuselage, [1, 2, 3]) &&
            ONE_OF(layout.nose, [1, 2]) &&
            ONE_OF(layout.wing, [1, 2]) &&
            ONE_OF(layout.engine, ["jet", "prop"]) &&
            ONE_OF(layout.fin, [1, 2])
        );
    }
    return false;
}

/**
 * Checks the wishes of a tender: the layout and the values within the limits of the vehicle type.
 *
 * @returns {string|null} Error code.
 */
export function checkWishes(type, wishes) {
    const limits = TENDER_LIMITS[type];
    if (limits == null || wishes == null) return "invalid_request";
    if (!checkLayout(type, wishes.layout)) return "invalid_wishes";
    for (const [key, [min, max]] of Object.entries(limits)) {
        const value = Number(wishes[key]);
        if (!Number.isFinite(value) || value < min || value > max) return "invalid_wishes";
    }
    return null;
}

/**
 * A manufacturer takes the wished layout and changes some details its own way.
 */
function varyLayout(type, layout, random) {
    const varied = structuredClone(layout);
    if (type === "bus") {
        if (random() < TENDER_VARIATION) varied.rear = randomInt(random, 1, 2);
        if (random() < TENDER_VARIATION && !varied.doubleDecker) {
            // one roof unit more or less
            const index = randomInt(random, 1, varied.segments.length - 2);
            varied.roof = {...varied.roof};
            if (varied.roof[index] != null) delete varied.roof[index];
            else varied.roof[index] = random() < 0.5 ? "ac" : "battery";
        }
    } else if (type === "train" && random() < TENDER_VARIATION) {
        varied.roof = varied.roof === "ac" ? "pantograph" : "ac";
    } else if (type === "plane" && random() < TENDER_VARIATION) {
        varied.fin = varied.fin === 1 ? 2 : 1;
    }
    return varied;
}

function busLayout(capacity, doubleDecker, random, manufacturer) {
    const perSegment = 10 * (doubleDecker ? DOUBLE_DECK_FACTOR : 1);
    const count = Math.min(Math.max(Math.round(capacity / perSegment), 4), 11);
    // wheels at the back and before the front door, a door at the front and in the middle
    const segments = new Array(count).fill("w");
    segments[0] = "r";
    segments[count - 2] = "r";
    segments[count - 1] = "d";
    if (count > 5) segments[Math.floor(count / 2)] = "d";
    const roof = {};
    const roofPart = random() < 0.5 ? "ac" : "battery";
    for (let i = 1; i < count - 2; i += randomInt(random, 2, 4)) {
        if (!doubleDecker && random() < 0.7) roof[i] = roofPart;
    }
    return {
        front: pick(random, manufacturer.fronts),
        rear: randomInt(random, 1, 2),
        segments: segments.join(""),
        roof,
        doubleDecker: Boolean(doubleDecker),
    };
}

function layoutFor(type, wishes, random, manufacturer) {
    if (type === "bus") return busLayout(wishes.capacity, wishes.doubleDecker, random, manufacturer);
    if (type === "train") {
        return {
            front: wishes.maxSpeed > 220 ? 3 : pick(random, manufacturer.fronts),
            roof: random() < 0.75 ? "pantograph" : "ac",
            doubleDecker: Boolean(wishes.doubleDecker),
        };
    }
    // the fuselage with the closest capacity, propellers for slow planes
    const fuselage = Object.keys(PLANE_CAPACITY)
        .map(Number)
        .reduce((a, b) =>
            Math.abs(PLANE_CAPACITY[b] - wishes.capacity) < Math.abs(PLANE_CAPACITY[a] - wishes.capacity) ? b : a,
        );
    const prop = wishes.maxSpeed < 600;
    return {
        fuselage,
        nose: pick(random, manufacturer.fronts),
        wing: prop ? 2 : 1,
        engine: prop ? "prop" : "jet",
        fin: prop ? 2 : randomInt(random, 1, 2),
    };
}

/**
 * Offers of the manufacturers for a tender. Same tender and seed give the same offers, so the
 * server can create them again when one is accepted.
 *
 * @param {{type: string, wishes: Object, seed: number}} tender
 * @returns {Design[]} Designs without id.
 */
export function generateOffers({type, wishes, seed}) {
    const random = createRandom(seed);
    const keys = Object.keys(MANUFACTURERS).filter((key) => MANUFACTURERS[key].types.includes(type));
    const chosen = [];
    while (chosen.length < Math.min(TENDER_OFFERS, keys.length)) {
        const key = pick(random, keys);
        if (!chosen.includes(key)) chosen.push(key);
    }
    const limits = TENDER_LIMITS[type];
    const clamp = (value, [min, max]) => Math.min(Math.max(value, min), max);
    return chosen.map((key) => {
        const manufacturer = MANUFACTURERS[key];
        // older tenders only had numbers, the manufacturers designed the whole layout then
        const layout =
            wishes.layout != null
                ? varyLayout(type, wishes.layout, random)
                : layoutFor(type, wishes, random, manufacturer);
        const maxSpeed = Math.round(
            clamp(wishes.maxSpeed * (0.92 + random() * 0.12) * Math.sqrt(manufacturer.quality), limits.maxSpeed),
        );
        const consumption =
            Math.round(
                clamp((wishes.consumption * (0.9 + random() * 0.25)) / manufacturer.quality, limits.consumption) * 100,
            ) / 100;
        const design = {type, manufacturer: key, maxSpeed, consumption, layout};
        const capacity = seatsPerCar(design);
        // a manufacturer comes closer to the wished price, but never below 85 % of its own price
        const own = designPrice(type, {capacity, maxSpeed, consumption}, key);
        const price = Math.round(Math.max(own * 0.85, Math.min(own, wishes.price * 1.1)) / 50) * 50;
        const number = type === "plane" ? `-${randomInt(random, 1, 9)}00` : ` ${Math.round(capacity / 10)}`;
        return {...design, price, name: pick(random, manufacturer.series) + number};
    });
}
