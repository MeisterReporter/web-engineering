import {DRIVES, OWN_DESIGN, VEHICLES} from "./balancing.js";
import {driveAvailable, techFactor} from "./era.js";
import {designPrice, tenderLimits} from "./vehicles.js";

/** Parts snap to this grid, in cells (the unit of the models). */
export const SNAP = 0.01;
const MAX_PARTS = 120;
const LIMITS = {x: 1.5, y: 2.5, z: 1.2};

/**
 * Parts of the vehicle builder. size: [width, length, height] in cells, the origin of a part is the middle of
 * its bottom. Flags say what a part does: cab (the driver sits there), body (passengers can be inside),
 * door, wheel (bogies and landing gear too), seats and standing (places), power (kW) with the energy it
 * runs on, thirst (fuel per power compared with others), pace (top speed compared with others), tank (energy it stores), battery, pantograph, ac. aero makes a vehicle faster, mirror draws the
 * model mirrored (the left wing).
 */
export const PARTS = {
    // buses
    bus_cab_1: {type: "bus", category: "body", size: [0.26, 0.06, 0.27], weight: 0.5, cab: true, body: true, aero: 1},
    bus_cab_2: {
        type: "bus",
        category: "body",
        size: [0.26, 0.06, 0.27],
        weight: 0.5,
        cab: true,
        body: true,
        aero: 1.02,
    },
    bus_cab_3: {
        type: "bus",
        category: "body",
        size: [0.26, 0.06, 0.27],
        weight: 0.5,
        cab: true,
        body: true,
        aero: 1.04,
    },
    bus_body: {type: "bus", category: "body", size: [0.26, 0.08, 0.27], weight: 0.4, body: true},
    bus_window: {type: "bus", category: "body", size: [0.26, 0.08, 0.27], weight: 0.4, body: true},
    bus_door: {type: "bus", category: "body", size: [0.26, 0.08, 0.27], weight: 0.4, body: true, door: true},
    bus_rear_1: {type: "bus", category: "body", size: [0.26, 0.06, 0.27], weight: 0.3, body: true},
    bus_rear_2: {type: "bus", category: "body", size: [0.26, 0.06, 0.27], weight: 0.3, body: true, cooling: 1.05},
    bus_wheel: {type: "bus", category: "chassis", size: [0.04, 0.1, 0.1], weight: 0.15, wheel: true},
    diesel_engine: {type: "bus", category: "drive", size: [0.2, 0.1, 0.1], weight: 0.8, power: 200, energy: "diesel"},
    electric_motor: {
        type: "bus",
        category: "drive",
        size: [0.16, 0.08, 0.08],
        weight: 0.4,
        power: 220,
        energy: "power",
    },
    bus_battery: {type: "bus", category: "drive", size: [0.2, 0.12, 0.05], weight: 0.6, battery: true},
    bus_seats: {type: "bus", category: "interior", size: [0.22, 0.07, 0.1], weight: 0.08, seats: 6, inside: true},
    bus_standing: {type: "bus", category: "interior", size: [0.22, 0.08, 0.02], weight: 0, standing: 12, inside: true},
    bus_ac: {type: "bus", category: "roof", size: [0.16, 0.12, 0.05], weight: 0.2, ac: true},
    // trains: one car, a train is several of them
    train_cab_1: {
        type: "train",
        category: "body",
        size: [0.3, 0.16, 0.34],
        weight: 1.2,
        cab: true,
        body: true,
        aero: 1,
    },
    train_cab_2: {
        type: "train",
        category: "body",
        size: [0.3, 0.16, 0.34],
        weight: 1.2,
        cab: true,
        body: true,
        aero: 1.03,
    },
    train_cab_3: {
        type: "train",
        category: "body",
        size: [0.3, 0.16, 0.34],
        weight: 1.2,
        cab: true,
        body: true,
        aero: 1.06,
    },
    train_body: {type: "train", category: "body", size: [0.3, 0.16, 0.34], weight: 0.8, body: true},
    train_window: {type: "train", category: "body", size: [0.3, 0.16, 0.34], weight: 0.8, body: true},
    train_door: {type: "train", category: "body", size: [0.3, 0.16, 0.34], weight: 0.8, body: true, door: true},
    bogie: {type: "train", category: "chassis", size: [0.26, 0.22, 0.07], weight: 1.2, wheel: true},
    maglev_skid: {type: "train", category: "chassis", size: [0.3, 0.3, 0.06], weight: 0.8, wheel: true, maglev: true},
    diesel_pack: {
        type: "train",
        category: "drive",
        size: [0.26, 0.15, 0.12],
        weight: 1.5,
        power: 600,
        energy: "diesel",
    },
    traction_motor: {
        type: "train",
        category: "drive",
        size: [0.2, 0.12, 0.06],
        weight: 0.8,
        power: 700,
        energy: "power",
    },
    steam_boiler: {type: "train", category: "drive", size: [0.24, 0.3, 0.24], weight: 3, power: 500, energy: "coal"},
    train_battery: {type: "train", category: "drive", size: [0.26, 0.16, 0.06], weight: 1, battery: true},
    pantograph: {type: "train", category: "roof", size: [0.14, 0.16, 0.08], weight: 0.2, pantograph: true},
    train_seats: {type: "train", category: "interior", size: [0.26, 0.08, 0.11], weight: 0.06, seats: 8, inside: true},
    train_standing: {
        type: "train",
        category: "interior",
        size: [0.26, 0.15, 0.02],
        weight: 0,
        standing: 10,
        inside: true,
    },
    train_ac: {type: "train", category: "roof", size: [0.16, 0.14, 0.05], weight: 0.2, ac: true},
    // planes
    plane_nose_1: {
        type: "plane",
        category: "body",
        size: [0.24, 0.16, 0.24],
        weight: 0.6,
        cab: true,
        body: true,
        aero: 1,
    },
    plane_nose_2: {
        type: "plane",
        category: "body",
        size: [0.24, 0.16, 0.24],
        weight: 0.6,
        cab: true,
        body: true,
        aero: 1.05,
    },
    plane_body: {type: "plane", category: "body", size: [0.24, 0.12, 0.24], weight: 0.5, body: true},
    plane_window: {type: "plane", category: "body", size: [0.24, 0.12, 0.24], weight: 0.5, body: true},
    plane_door: {type: "plane", category: "body", size: [0.24, 0.12, 0.24], weight: 0.5, body: true, door: true},
    plane_tail_1: {type: "plane", category: "body", size: [0.24, 0.2, 0.36], weight: 0.6, tail: true},
    plane_tail_2: {type: "plane", category: "body", size: [0.24, 0.2, 0.4], weight: 0.6, tail: true, aero: 1.02},
    wing_straight_r: {
        type: "plane",
        category: "wings",
        size: [0.6, 0.18, 0.03],
        weight: 0.8,
        wing: 1,
        model: "wing_straight",
    },
    wing_straight_l: {
        type: "plane",
        category: "wings",
        size: [0.6, 0.18, 0.03],
        weight: 0.8,
        wing: -1,
        model: "wing_straight",
        mirror: true,
    },
    wing_swept_r: {
        type: "plane",
        category: "wings",
        size: [0.6, 0.22, 0.03],
        weight: 0.8,
        wing: 1,
        aero: 1.05,
        model: "wing_swept",
    },
    wing_swept_l: {
        type: "plane",
        category: "wings",
        size: [0.6, 0.22, 0.03],
        weight: 0.8,
        wing: -1,
        aero: 1.05,
        model: "wing_swept",
        mirror: true,
    },
    jet_engine: {type: "plane", category: "drive", size: [0.08, 0.16, 0.08], weight: 0.7, power: 1500, fuel: true},
    prop_engine: {
        type: "plane",
        category: "drive",
        size: [0.1, 0.1, 0.1],
        weight: 0.5,
        power: 900,
        fuel: true,
        thirst: 0.7,
        pace: 0.7,
    },
    eprop_engine: {
        type: "plane",
        category: "drive",
        size: [0.1, 0.1, 0.1],
        weight: 0.4,
        power: 800,
        energy: "power",
        pace: 0.6,
    },
    landing_gear: {type: "plane", category: "chassis", size: [0.04, 0.06, 0.12], weight: 0.2, wheel: true},
    fuel_tank: {type: "plane", category: "drive", size: [0.14, 0.12, 0.08], weight: 0.4, tank: "kerosene"},
    hydrogen_tank: {type: "plane", category: "drive", size: [0.16, 0.16, 0.12], weight: 0.6, tank: "hydrogen"},
    plane_battery: {type: "plane", category: "drive", size: [0.16, 0.12, 0.06], weight: 0.9, battery: true},
    plane_seats: {type: "plane", category: "interior", size: [0.2, 0.06, 0.1], weight: 0.05, seats: 6, inside: true},
};

export const PART_CATEGORIES = ["body", "chassis", "wings", "drive", "interior", "roof"];

// a normal vehicle of the type: its weight and power per weight
const REFERENCE = {bus: {weight: 6.2, ratio: 32}, train: {weight: 8.6, ratio: 80}, plane: {weight: 8.4, ratio: 360}};
const BUILD_PARTS = {bus: 22, train: 18, plane: 22};

/** Model of a part. */
export function partModel(key) {
    return `part_${PARTS[key].model ?? key}`;
}

/**
 * Size of a placed part, a quarter turn swaps width and length.
 */
function extent(placed) {
    const [w, l, h] = PARTS[placed.part].size;
    return placed.rot % 2 === 1 ? [l, w, h] : [w, l, h];
}

/**
 * The box a placed part takes, {min, max} per axis (x across, y along the vehicle, z up).
 */
export function partBox(placed) {
    const [w, l, h] = extent(placed);
    return {
        min: {x: placed.x - w / 2, y: placed.y - l / 2, z: placed.z},
        max: {x: placed.x + w / 2, y: placed.y + l / 2, z: placed.z + h},
    };
}

/**
 * Checks the shape of a list of parts: known parts of the type on the grid inside the building area.
 */
export function checkParts(type, parts) {
    if (!Array.isArray(parts) || parts.length === 0 || parts.length > MAX_PARTS) return false;
    return parts.every(
        (p) =>
            p != null &&
            PARTS[p.part]?.type === type &&
            [p.x, p.y, p.z].every((v) => typeof v === "number" && Number.isFinite(v)) &&
            Math.abs(p.x) <= LIMITS.x &&
            Math.abs(p.y) <= LIMITS.y &&
            p.z >= 0 &&
            p.z <= LIMITS.z &&
            [0, 1, 2, 3].includes(p.rot),
    );
}

/**
 * The drive the parts make: a diesel engine, an electric motor with a battery or the rails, engines with
 * a tank. null when nothing drives the vehicle.
 */
export function partsDrive(type, parts) {
    const has = (test) => parts.some((p) => test(PARTS[p.part]));
    const motor = has((part) => part.energy === "power");
    const battery = has((part) => part.battery);
    if (type === "bus") {
        if (has((part) => part.energy === "diesel")) return "diesel";
        return motor && battery ? "electric" : null;
    }
    if (type === "train") {
        if (has((part) => part.energy === "coal")) return "steam";
        if (has((part) => part.maglev)) return motor ? "maglev" : null;
        if (has((part) => part.energy === "diesel")) return "diesel";
        if (motor && has((part) => part.pantograph)) return "electric";
        return motor && battery ? "battery" : null;
    }
    if (has((part) => part.fuel)) {
        if (has((part) => part.tank === "hydrogen")) return "hydrogen";
        return has((part) => part.tank === "kerosene") ? "kerosene" : null;
    }
    return motor && battery ? "electric" : null;
}

function inside(placed, bodies) {
    const box = partBox(placed);
    const middle = {x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: box.min.z};
    return bodies.some((body) => {
        const b = partBox(body);
        return (
            middle.x >= b.min.x &&
            middle.x <= b.max.x &&
            middle.y >= b.min.y &&
            middle.y <= b.max.y &&
            middle.z >= b.min.z - SNAP &&
            middle.z < b.max.z
        );
    });
}

/**
 * What a vehicle has to have to drive and carry people, each with how much is there and what is needed.
 *
 * @returns {{key: string, have: number, need: number, ok: boolean}[]}
 */
export function buildRequirements(type, parts) {
    const count = (test) => parts.filter((p) => test(PARTS[p.part])).length;
    const bodies = parts.filter((p) => PARTS[p.part].body);
    const places = parts.reduce((sum, p) => sum + (PARTS[p.part].seats ?? 0) + (PARTS[p.part].standing ?? 0), 0);
    const loose = parts.filter((p) => PARTS[p.part].inside && !inside(p, bodies)).length;
    const wheels = parts.filter((p) => PARTS[p.part].wheel);
    // wheels have to stand on the ground and on both sides
    const grounded = wheels.filter((p) => p.z <= SNAP + 1e-6);
    const left = grounded.filter((p) => p.x < 0).length;
    const right = grounded.filter((p) => p.x > 0).length;
    const requirement = (key, have, need) => ({key, have, need, ok: have >= need});
    const list = [
        requirement(
            "cab",
            count((p) => p.cab),
            1,
        ),
        requirement(
            "door",
            count((p) => p.door),
            1,
        ),
    ];
    if (type === "bus") {
        list.push(requirement("wheels", grounded.length, 4), requirement("wheelSides", Math.min(left, right), 2));
    } else if (type === "train") {
        list.push(requirement("bogies", grounded.length, 2));
    } else {
        const sides = Math.min(
            count((p) => p.wing === 1),
            count((p) => p.wing === -1),
        );
        list.push(
            requirement("gear", grounded.length, 3),
            requirement("wings", sides, 1),
            requirement(
                "tail",
                count((p) => p.tail),
                1,
            ),
        );
    }
    list.push(
        requirement("drive", partsDrive(type, parts) == null ? 0 : 1, 1),
        requirement("places", places, 1),
        {key: "inside", have: loose, need: 0, ok: loose === 0},
        {key: "oneCab", have: count((p) => p.cab), need: 1, ok: count((p) => p.cab) <= (type === "train" ? 2 : 1)},
    );
    return list;
}

/**
 * Values of a built vehicle: weight, power, places, speed and consumption. The speed comes from the power
 * per weight and the shape, the consumption from the weight. Research makes both better.
 *
 * @param {string} type
 * @param {Object[]} parts
 * @param {{speed: number, consumption: number}} bonus - See labBonus.
 * @param {number} year
 */
export function buildStats(type, parts, bonus, year) {
    let weight = 0;
    let power = 0;
    let seats = 0;
    let standing = 0;
    let aero = 1;
    let cooling = 1;
    // propellers need less fuel than jets, the engines count by their power
    let thirst = 0;
    // propellers can't fly as fast as jets
    let pace = 0;
    for (const placed of parts) {
        const part = PARTS[placed.part];
        weight += part.weight;
        power += part.power ?? 0;
        seats += part.seats ?? 0;
        standing += part.standing ?? 0;
        if (part.cab || part.wing != null || part.tail) aero = Math.max(aero, part.aero ?? 1);
        cooling = Math.max(cooling, part.cooling ?? 1);
        thirst += (part.power ?? 0) * (part.thirst ?? 1);
        pace += (part.power ?? 0) * (part.pace ?? 1);
    }
    const drive = partsDrive(type, parts);
    const reference = REFERENCE[type];
    const result = {weight, power: power * cooling, capacity: seats + standing, seats, standing, drive};
    if (drive == null) return {...result, maxSpeed: 0, consumption: 0};
    const entry = DRIVES[type][drive];
    const ratio = Math.min(Math.max(result.power / Math.max(weight, 0.1) / reference.ratio, 0.4), 2.2);
    const [slowest, fastest] = tenderLimits(type, drive, year).maxSpeed;
    const engines = power > 0 ? pace / power : 1;
    const speed = (entry.refSpeed ?? VEHICLES[type].refSpeed) * ratio ** 0.35 * aero * engines * (1 + bonus.speed);
    const consumption =
        entry.ref *
        techFactor(year) *
        (weight / reference.weight) ** 0.6 *
        (power > 0 ? thirst / power : 1) *
        (1 + bonus.consumption);
    return {
        ...result,
        maxSpeed: Math.round(Math.min(Math.max(speed, slowest), fastest)),
        consumption: Math.round(consumption * 100) / 100,
    };
}

/**
 * Why a built vehicle can't be released, null when it can.
 *
 * @param {{type: string, parts: Object[]}} draft
 * @param {{parts: Set<string>, stacking: boolean}} options - What is researched, see labOptions.
 * @param {number} year
 * @returns {string|null} "invalid_layout", "requires_research", "drive_unavailable" or "incomplete".
 */
export function buildProblem({type, parts}, options, year) {
    if (VEHICLES[type] == null || !checkParts(type, parts)) return "invalid_layout";
    if (!parts.every((p) => options.parts.has(p.part))) return "requires_research";
    // a second floor needs the research of double deckers
    const floor = Math.min(...parts.filter((p) => PARTS[p.part].body).map((p) => p.z));
    const stacked = parts.some((p) => PARTS[p.part].body && p.z > floor + PARTS[p.part].size[2] / 2);
    if (stacked && !options.stacking) return "requires_research";
    if (!buildRequirements(type, parts).every((r) => r.ok)) return "incomplete";
    const drive = partsDrive(type, parts);
    if (!driveAvailable(type, drive, year)) return "drive_unavailable";
    return null;
}

/**
 * The parts placed like the map needs them: one unit with its length, centered along the vehicle.
 */
export function partsUnit(parts) {
    const boxes = parts.map(partBox);
    const front = Math.max(...boxes.map((b) => b.max.y));
    const back = Math.min(...boxes.map((b) => b.min.y));
    const middle = (front + back) / 2;
    return {
        length: front - back,
        parts: parts.map((p) => ({
            name: partModel(p.part),
            role: "part",
            x: p.x,
            y: p.y - middle,
            z: p.z,
            rot: (p.rot * Math.PI) / 2,
            mirror: PARTS[p.part].mirror === true,
        })),
        logos: [],
    };
}

/**
 * Minutes to build one vehicle, more parts take longer.
 */
export function buildMinutes(type, parts, bonus) {
    return Math.max(
        OWN_DESIGN.buildMinutes[type] * (parts.length / BUILD_PARTS[type]) ** 0.5 * (1 + bonus.buildTime),
        0.5,
    );
}

/**
 * Price of a built vehicle like a bought one with the same values.
 */
export function buildPrice(type, stats, year) {
    return designPrice(type, stats, null, stats.drive, year);
}

const row = (part, ys, x, z, rot = 0) => ys.map((y) => ({part, x, y, z, rot}));

/**
 * A vehicle that drives, to start a new design with. Only parts of the first research of the type.
 */
export function starterParts(type) {
    if (type === "bus") {
        return [
            {part: "bus_cab_1", x: 0, y: 0.35, z: 0.04, rot: 0},
            ...[0.28, -0.04].map((y) => ({part: "bus_door", x: 0, y, z: 0.04, rot: 0})),
            ...row("bus_window", [0.2, 0.12, 0.04, -0.12, -0.2, -0.28], 0, 0.04),
            {part: "bus_rear_1", x: 0, y: -0.35, z: 0.04, rot: 0},
            ...row("bus_wheel", [0.2, -0.2], 0.15, 0),
            ...row("bus_wheel", [0.2, -0.2], -0.15, 0),
            {part: "diesel_engine", x: 0, y: -0.28, z: 0.04, rot: 0},
            ...row("bus_seats", [0.2, 0.12, 0.04, -0.12, -0.2, -0.28], 0, 0.05),
            ...row("bus_standing", [0.28, -0.04], 0, 0.05),
        ];
    }
    if (type === "train") {
        return [
            {part: "train_cab_1", x: 0, y: 0.4, z: 0.07, rot: 0},
            {part: "train_door", x: 0, y: 0.24, z: 0.07, rot: 0},
            ...row("train_window", [0.08, -0.08, -0.24], 0, 0.07),
            {part: "train_door", x: 0, y: -0.4, z: 0.07, rot: 0},
            ...row("bogie", [0.3, -0.3], 0, 0),
            {part: "diesel_pack", x: 0, y: 0, z: 0.0, rot: 0},
            ...row("train_seats", [0.12, 0.04, -0.04, -0.12, -0.2, -0.28], 0, 0.08),
            ...row("train_standing", [0.24, -0.4], 0, 0.08),
        ];
    }
    return [
        {part: "plane_nose_1", x: 0, y: 0.38, z: 0.12, rot: 0},
        {part: "plane_door", x: 0, y: 0.24, z: 0.12, rot: 0},
        ...row("plane_window", [0.12, 0, -0.12, -0.24], 0, 0.12),
        {part: "plane_tail_1", x: 0, y: -0.4, z: 0.12, rot: 0},
        {part: "wing_straight_r", x: 0.42, y: 0, z: 0.16, rot: 0},
        {part: "wing_straight_l", x: -0.42, y: 0, z: 0.16, rot: 0},
        ...row("prop_engine", [0.12], 0.3, 0.06),
        ...row("prop_engine", [0.12], -0.3, 0.06),
        {part: "landing_gear", x: 0, y: 0.3, z: 0, rot: 0},
        ...row("landing_gear", [-0.06], 0.1, 0),
        ...row("landing_gear", [-0.06], -0.1, 0),
        {part: "fuel_tank", x: 0, y: -0.06, z: 0.13, rot: 0},
        ...row("plane_seats", [0.15, 0.09, 0.03, -0.03, -0.09, -0.15, -0.21, -0.27], 0, 0.13),
    ];
}
