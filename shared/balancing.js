// All numbers that influence the gameplay live here, so they can be tuned in one place.
// Money values are in "Taler", times in seconds unless noted otherwise.

// Terrain

/** Number of cells per side of the playing field. */
export const GRID_SIZE = 64;
/** Size of one cell in meters. */
export const CELL_METERS = 30;
/** Zoom level of the terrain tiles, at z13 one tile pixel is about 12-19 m. */
export const TILE_ZOOM = 13;
/** Heights are multiplied by this for the 3D view, otherwise most places look completely flat. */
export const HEIGHT_EXAGGERATION = 2.5;
/** Max. visible height difference in cells, the exaggeration is reduced for mountains. */
export const MAX_RELIEF = 16;
/** Cells with an average height at or below this are water. */
export const SEA_LEVEL = 0;
/** Zoom of the map tiles that are used to find rivers and lakes (one pixel is about 6-10 m). */
export const WATER_MAP_ZOOM = 14;
/** A cell is water if at least this share of its map pixels has the water color. */
export const WATER_SHARE = 0.5;
/** Max. slope (height difference / cell size) of a cell that can carry a building. */
export const MAX_SLOPE_BUILDING = 0.25;
export const MAX_SLOPE_ROAD = 0.3;
/** Trains can't climb much, so rails have the strictest limit. */
export const MAX_SLOPE_RAIL = 0.12;

// Economy

export const START_MONEY = 20000;
/** Income while offline is only paid for this many hours. */
export const MAX_OFFLINE_HOURS = 24;

// Buildings
// size: [width, depth] in cells. cost: building price, upkeep and income: per minute.
// capacity: passengers that can be there at the same time without damage.
// fun: 0..1, dampens the health loss. health: max. health at level 1.
// supply: substations (and the switchyard of a coal power plant) supply every building within this radius
// (in cells) with the power of their grid. railSupply: the same for the rails of electric trains.
// wire: "line" (on masts) or "cable" (in the ground, also under roads and rails), they connect power plants,
// storage and substations to one grid. layer "underground": shares the cell with what is on the ground.
// vehicles: how many vehicles a depot (or airport) can maintain.
// powerUse: MW the building needs, without power in range it brings no income.
// production: MW a power plant makes, reliability: share of it that is there all the time (wind and sun
// need storage for the rest). storage: MWh. fuel: how many vehicles it supplies per energy.
// emissions: exhaust that counts for the air of the city. variants: number of models for more variety.
// nearWater: has to touch water. sensitive: suffers this many times from exhaust and bad neighbours.
// aura: effects on the surroundings, {radius, key, value, targets}:
//   key "income" changes the income of the targets (building types or "homes"),
//   key "satisfaction" / "demand" changes the lines with a stop in the radius (targets "stops").
// unlock / levelUnlock: conditions that all have to be met, see shared/unlocks.js.
// Possible conditions:
//   {type: "level", min}                       player level (derived from the city value)
//   {type: "value", min}                       city value
//   {type: "money", min}                       current money
//   {type: "year", min}                        year of the city
//   {type: "building", id, minLevel?, count?}  existing building(s)
//   {type: "capacity", category, min}          sum of the capacity of one category

export const BUILD_CATEGORIES = ["transport", "destination", "city", "infrastructure"];

export const BUILDINGS = {
    road: {
        category: "transport",
        size: [1, 1],
        cost: 40,
        upkeep: 0.1,
        track: "road",
        maxSlope: MAX_SLOPE_ROAD,
        maxLevel: 1,
    },
    rail: {
        category: "transport",
        size: [1, 1],
        cost: 120,
        upkeep: 0.3,
        track: "rail",
        maxSlope: MAX_SLOPE_RAIL,
        maxLevel: 1,
    },
    // curves fill all their cells, the way is a quarter circle, see shared/tracks.js
    road_curve_2: {
        category: "transport",
        size: [2, 2],
        cost: 120,
        upkeep: 0.3,
        track: "road",
        curve: 2,
        maxSlope: MAX_SLOPE_ROAD,
        maxLevel: 1,
    },
    road_curve_3: {
        category: "transport",
        size: [3, 3],
        cost: 200,
        upkeep: 0.5,
        track: "road",
        curve: 3,
        maxSlope: MAX_SLOPE_ROAD,
        maxLevel: 1,
    },
    rail_curve_2: {
        category: "transport",
        size: [2, 2],
        cost: 360,
        upkeep: 0.9,
        track: "rail",
        curve: 2,
        maxSlope: MAX_SLOPE_RAIL,
        maxLevel: 1,
    },
    rail_curve_3: {
        category: "transport",
        size: [3, 3],
        cost: 600,
        upkeep: 1.5,
        track: "rail",
        curve: 3,
        maxSlope: MAX_SLOPE_RAIL,
        maxLevel: 1,
    },
    bus_stop: {
        category: "transport",
        size: [1, 1],
        cost: 300,
        upkeep: 0.5,
        capacity: 30,
        fun: 0.1,
        health: 60,
        maxLevel: 3,
        station: "bus",
        connects: "road",
    },
    train_station: {
        category: "transport",
        size: [2, 3],
        cost: 3000,
        upkeep: 3,
        capacity: 120,
        fun: 0.2,
        health: 150,
        maxLevel: 3,
        station: "train",
        connects: "rail",
        maxSlope: MAX_SLOPE_RAIL,
        unlock: [{type: "building", id: "bus_stop", count: 2}],
        levelUnlock: {3: [{type: "money", min: 10000}]},
    },
    airport: {
        category: "transport",
        size: [4, 4],
        cost: 15000,
        upkeep: 12,
        capacity: 200,
        fun: 0.3,
        health: 300,
        maxLevel: 3,
        station: "plane",
        vehicles: 2,
        maxSlope: 0.1,
        unlock: [
            {type: "building", id: "train_station"},
            {type: "capacity", category: "transport", min: 200},
        ],
        levelUnlock: {2: [{type: "building", id: "train_station", minLevel: 2}]},
    },
    hotel: {
        category: "destination",
        size: [2, 2],
        cost: 2500,
        upkeep: 2,
        income: 4.5,
        capacity: 60,
        fun: 0.3,
        health: 100,
        maxLevel: 3,
        powerUse: 2,
        unlock: [{type: "level", min: 2}],
    },
    hotel_budget: {
        category: "destination",
        size: [2, 2],
        cost: 1500,
        upkeep: 1.2,
        income: 3,
        capacity: 70,
        fun: 0.15,
        health: 80,
        maxLevel: 3,
        powerUse: 1.5,
        unlock: [{type: "level", min: 2}],
    },
    hotel_luxury: {
        category: "destination",
        size: [2, 2],
        cost: 6000,
        upkeep: 4,
        income: 8,
        capacity: 40,
        fun: 0.5,
        health: 120,
        maxLevel: 3,
        powerUse: 3,
        sensitive: 2,
        unlock: [{type: "level", min: 4}],
    },
    museum: {
        category: "destination",
        size: [2, 2],
        cost: 3500,
        upkeep: 3,
        income: 4,
        capacity: 80,
        fun: 0.6,
        health: 110,
        maxLevel: 3,
        powerUse: 1.5,
        unlock: [{type: "building", id: "hotel"}],
    },
    // parks in three sizes: a green patch for one cell, the park and the big city park
    park_small: {
        category: "destination",
        size: [1, 1],
        cost: 300,
        upkeep: 0.3,
        capacity: 15,
        fun: 0.35,
        health: 30,
        maxLevel: 2,
    },
    park: {
        category: "destination",
        size: [2, 2],
        cost: 800,
        upkeep: 0.8,
        capacity: 50,
        fun: 0.5,
        health: 80,
        maxLevel: 2,
    },
    park_large: {
        category: "destination",
        size: [3, 3],
        cost: 2600,
        upkeep: 2.2,
        capacity: 180,
        fun: 0.65,
        health: 260,
        maxLevel: 3,
        unlock: [{type: "value", min: 30000}],
    },
    stadium: {
        category: "destination",
        size: [3, 3],
        cost: 12000,
        upkeep: 8,
        income: 10,
        capacity: 400,
        fun: 0.7,
        health: 250,
        maxLevel: 3,
        powerUse: 4,
        unlock: [
            {type: "value", min: 80000},
            {type: "money", min: 15000},
        ],
    },
    residential: {
        category: "city",
        size: [1, 1],
        cost: 300,
        upkeep: 0.5,
        income: 1.5,
        capacity: 20,
        fun: 0.1,
        health: 40,
        maxLevel: 3,
        powerUse: 0.5,
        variants: 3,
    },
    // the politicians of the city meet here, it comes with the city and belongs to it (fixed: it can't be
    // built, moved or demolished)
    town_hall: {
        category: "city",
        size: [2, 2],
        cost: 0,
        upkeep: 0,
        capacity: 40,
        fun: 0.1,
        health: 120,
        maxLevel: 1,
        powerUse: 1,
        fixed: true,
    },
    house_small: {
        category: "city",
        size: [1, 1],
        cost: 200,
        upkeep: 0.3,
        income: 0.9,
        capacity: 10,
        fun: 0.15,
        health: 30,
        maxLevel: 2,
        // solar panels on the roof, it doesn't need the power grid
        powerUse: 0,
    },
    apartment: {
        category: "city",
        size: [2, 2],
        cost: 1400,
        upkeep: 1.6,
        income: 5,
        capacity: 80,
        fun: 0.1,
        health: 90,
        maxLevel: 3,
        powerUse: 2,
        unlock: [{type: "building", id: "residential", count: 10}],
    },
    villa: {
        category: "city",
        size: [2, 2],
        cost: 2600,
        upkeep: 1.5,
        income: 6.5,
        capacity: 12,
        fun: 0.3,
        health: 60,
        maxLevel: 2,
        powerUse: 1,
        sensitive: 2,
        unlock: [{type: "level", min: 2}],
    },
    highrise: {
        category: "city",
        size: [2, 2],
        cost: 6000,
        upkeep: 5,
        income: 14,
        capacity: 220,
        fun: 0.1,
        health: 160,
        maxLevel: 3,
        powerUse: 6,
        // the shadow of the tower
        aura: [{radius: 2, key: "income", value: 0.9, targets: "homes"}],
        unlock: [
            {type: "year", min: 2012},
            {type: "building", id: "apartment", count: 2},
        ],
    },
    commercial: {
        category: "city",
        size: [1, 1],
        cost: 450,
        upkeep: 0.8,
        income: 2,
        capacity: 25,
        fun: 0.15,
        health: 40,
        maxLevel: 3,
        powerUse: 1,
        variants: 2,
    },
    supermarket: {
        category: "city",
        size: [2, 2],
        cost: 1800,
        upkeep: 1.5,
        income: 5,
        capacity: 60,
        fun: 0.2,
        health: 80,
        maxLevel: 2,
        powerUse: 2,
        // shopping around the corner makes living nearby more attractive
        aura: [{radius: 6, key: "income", value: 1.1, targets: "homes"}],
        unlock: [{type: "building", id: "residential", count: 10}],
    },
    bookstore: {
        category: "city",
        size: [1, 1],
        cost: 600,
        upkeep: 0.6,
        income: 1.6,
        capacity: 15,
        fun: 0.4,
        health: 35,
        maxLevel: 2,
        powerUse: 0.5,
        // something to read on the way
        aura: [{radius: 4, key: "satisfaction", value: 0.03, targets: "stops"}],
        unlock: [{type: "building", id: "bus_stop", count: 3}],
    },
    hairdresser: {
        category: "city",
        size: [1, 1],
        cost: 400,
        upkeep: 0.4,
        income: 1.4,
        capacity: 10,
        fun: 0.3,
        health: 30,
        maxLevel: 1,
        powerUse: 0.5,
        aura: [{radius: 3, key: "income", value: 1.05, targets: "homes"}],
    },
    kiosk: {
        category: "city",
        size: [1, 1],
        cost: 250,
        upkeep: 0.2,
        income: 0.8,
        capacity: 8,
        fun: 0.3,
        health: 25,
        maxLevel: 1,
        powerUse: 0.2,
        // waiting is nicer with a coffee
        aura: [{radius: 2, key: "satisfaction", value: 0.05, targets: "stops"}],
    },
    cinema: {
        category: "destination",
        size: [2, 2],
        cost: 4000,
        upkeep: 3,
        income: 7,
        capacity: 120,
        fun: 0.7,
        health: 120,
        maxLevel: 3,
        powerUse: 3,
        // people go out in the evening
        aura: [{radius: 5, key: "demand", value: 1.08, targets: "stops"}],
        unlock: [{type: "level", min: 2}],
    },
    industrial: {
        category: "city",
        size: [2, 2],
        cost: 1500,
        upkeep: 2,
        income: 6,
        capacity: 40,
        fun: 0,
        health: 80,
        maxLevel: 3,
        powerUse: 4,
        emissions: 1500,
        aura: [{radius: 3, key: "income", value: 0.9, targets: "homes"}],
        unlock: [{type: "building", id: "power_plant"}],
    },
    power_plant: {
        category: "infrastructure",
        size: [2, 2],
        cost: 4000,
        upkeep: 6,
        capacity: 10,
        fun: 0,
        health: 120,
        // the switchyard of the plant supplies its surroundings without a substation
        supply: 10,
        maxLevel: 3,
        production: 120,
        reliability: 1,
        emissions: 5000,
        aura: [{radius: 5, key: "income", value: 0.85, targets: "homes"}],
    },
    wind_turbine: {
        category: "infrastructure",
        size: [1, 1],
        cost: 2500,
        upkeep: 0.8,
        capacity: 0,
        fun: 0,
        health: 40,
        maxLevel: 2,
        production: 30,
        reliability: 0.35,
        // the rotor can be heard
        aura: [{radius: 2, key: "income", value: 0.9, targets: "homes"}],
        unlock: [{type: "building", id: "power_plant"}],
    },
    solar_park: {
        category: "infrastructure",
        size: [3, 3],
        cost: 3000,
        upkeep: 0.5,
        capacity: 0,
        fun: 0,
        health: 50,
        maxLevel: 2,
        production: 35,
        reliability: 0.25,
        unlock: [{type: "year", min: 2008}],
    },
    hydro_plant: {
        category: "infrastructure",
        size: [2, 2],
        cost: 7000,
        upkeep: 2,
        capacity: 10,
        fun: 0.1,
        health: 120,
        maxLevel: 2,
        production: 70,
        reliability: 0.9,
        nearWater: true,
        unlock: [{type: "level", min: 2}],
    },
    battery_storage: {
        category: "infrastructure",
        size: [2, 2],
        cost: 3500,
        upkeep: 1,
        capacity: 0,
        fun: 0,
        health: 60,
        maxLevel: 3,
        storage: 30,
        unlock: [{type: "year", min: 2012}],
    },
    pumped_storage: {
        category: "infrastructure",
        size: [3, 3],
        cost: 9000,
        upkeep: 2.5,
        capacity: 0,
        fun: 0.1,
        health: 120,
        maxLevel: 2,
        storage: 90,
        nearWater: true,
        unlock: [{type: "building", id: "hydro_plant"}],
    },
    hydrogen_storage: {
        category: "infrastructure",
        size: [2, 2],
        cost: 8000,
        upkeep: 2.5,
        capacity: 0,
        fun: 0,
        health: 90,
        maxLevel: 2,
        storage: 60,
        // the hydrogen can also be tanked by planes
        fuel: {hydrogen: 3},
        unlock: [{type: "year", min: 2032}],
    },
    fuel_depot: {
        category: "infrastructure",
        size: [2, 2],
        cost: 2500,
        upkeep: 1.5,
        capacity: 0,
        fun: 0,
        health: 70,
        maxLevel: 3,
        fuel: {diesel: 8, kerosene: 4},
        // it smells
        aura: [{radius: 3, key: "income", value: 0.9, targets: "homes"}],
    },
    coal_yard: {
        category: "infrastructure",
        size: [2, 2],
        cost: 1500,
        upkeep: 1,
        capacity: 0,
        fun: 0,
        health: 60,
        maxLevel: 2,
        fuel: {coal: 3},
        emissions: 500,
        aura: [{radius: 3, key: "income", value: 0.9, targets: "homes"}],
    },
    footpath: {
        category: "transport",
        size: [1, 1],
        cost: 15,
        upkeep: 0.02,
        capacity: 0,
        fun: 0,
        health: 10,
        maxLevel: 1,
        // only for people on foot, it leads them from the roads to the buildings
        track: "footpath",
    },
    power_line: {
        category: "infrastructure",
        size: [1, 1],
        cost: 25,
        upkeep: 0.05,
        capacity: 0,
        fun: 0,
        health: 10,
        maxLevel: 1,
        wire: "line",
        // nobody likes to live under a power line
        aura: [{radius: 1, key: "income", value: 0.95, targets: "homes"}],
    },
    power_cable: {
        category: "infrastructure",
        size: [1, 1],
        cost: 90,
        upkeep: 0.02,
        capacity: 0,
        fun: 0,
        health: 10,
        maxLevel: 1,
        wire: "cable",
        layer: "underground",
    },
    substation: {
        category: "infrastructure",
        size: [1, 1],
        cost: 600,
        upkeep: 1,
        capacity: 0,
        fun: 0,
        health: 30,
        maxLevel: 2,
        supply: 7,
        aura: [{radius: 1, key: "income", value: 0.95, targets: "homes"}],
    },
    traction_substation: {
        category: "infrastructure",
        size: [1, 1],
        cost: 900,
        upkeep: 1.5,
        capacity: 0,
        fun: 0,
        health: 30,
        maxLevel: 2,
        railSupply: 8,
        unlock: [{type: "building", id: "train_station"}],
    },
    tech_lab: {
        category: "infrastructure",
        size: [3, 2],
        cost: 15000,
        upkeep: 4,
        capacity: 0,
        fun: 0,
        health: 90,
        maxLevel: 3,
        powerUse: 3,
        // every level runs one more research at the same time
        unlock: [{type: "level", min: 3}],
    },
    // the first building of a company: the name, the logo and the policy are made here, every level allows
    // more of the policy (POLICY_LEVELS)
    headquarters: {
        category: "infrastructure",
        size: [2, 2],
        cost: 2500,
        upkeep: 2,
        capacity: 0,
        fun: 0,
        health: 80,
        maxLevel: 3,
        powerUse: 1,
        single: true,
    },
    bus_depot: {
        category: "infrastructure",
        size: [2, 2],
        cost: 2000,
        upkeep: 2,
        capacity: 10,
        fun: 0,
        health: 80,
        vehicles: 6,
        connects: "road",
        maxLevel: 3,
    },
    train_depot: {
        category: "infrastructure",
        size: [2, 3],
        cost: 6000,
        upkeep: 5,
        capacity: 10,
        fun: 0,
        health: 120,
        vehicles: 3,
        connects: "rail",
        maxSlope: MAX_SLOPE_RAIL,
        maxLevel: 3,
        unlock: [{type: "building", id: "train_station"}],
    },
};

// Levels

/** Moving a building costs this share of what was paid for it (building and upgrades). */
export const MOVE_FEE = 0.05;

/** Upgrade price = cost * factor * current level */
export const UPGRADE_COST_FACTOR = 0.8;
/** Bonus per level above 1, relative to the level 1 value. */
export const LEVEL_BONUS = {
    capacity: 0.5,
    fun: 0.1,
    health: 0.4,
    upkeep: 0.5,
    income: 0.3,
    vehicles: 0.5,
    supply: 0.25,
    railSupply: 0.25,
    powerUse: 0.5,
    production: 0.5,
    storage: 0.5,
    fuel: 0.5,
};

/** Building types where people live, targets of auras with "homes". */
export const HOMES = ["residential", "house_small", "apartment", "villa", "highrise"];

// Energy and fuel

/** Every city has a public filling station: vehicles that can tank without an own depot. */
export const BASE_FUEL = {diesel: 6, kerosene: 2, coal: 1, hydrogen: 0};
/** One MWh of storage makes this many MW of wind and sun usable all the time. */
export const STORAGE_FACTOR = 0.8;
/** The player level goes up every LEVEL_STEP of city value. */
export const LEVEL_STEP = 25000;

// Building

/** Bridges cost this times the normal price per cell over water. */
export const BRIDGE_COST_FACTOR = 4;
/** Share of the money spent (building + upgrades) that is paid back on demolition. */
export const DEMOLISH_REFUND = 0.5;
/** The last action can be undone for this many seconds, with a full refund. */
export const UNDO_SECONDS = 10;

// Vehicles
// Everything per vehicle type. The single vehicles (capacity, speed, price...) come from their design,
// see the catalog below and shared/vehicles.js.
// speedScale: cells per second for 1 km/h. energyPrice: money per consumption unit.
// ticketPrice: default and allowed range of the ticket price of a line.

export const VEHICLES = {
    bus: {
        defaultDesign: "citara",
        depot: "bus_depot",
        station: "bus",
        defaultDrive: "diesel",
        speedScale: 0.0375,
        ticketPrice: {default: 2.5, min: 0.5, max: 10},
        basePrice: 2000,
        refCapacity: 70,
        refSpeed: 80,
        cars: {min: 1, max: 1},
    },
    train: {
        defaultDesign: "desira",
        depot: "train_depot",
        station: "train",
        defaultDrive: "electric",
        speedScale: 0.0375,
        ticketPrice: {default: 6, min: 1, max: 30},
        basePrice: 5000,
        refCapacity: 80,
        refSpeed: 140,
        cars: {min: 2, max: 8},
        /** Price of every car above the minimum, as share of the base price. */
        carPrice: 0.35,
    },
    plane: {
        defaultDesign: "e197",
        depot: "airport",
        station: "plane",
        defaultDrive: "kerosene",
        speedScale: 0.0175,
        ticketPrice: {default: 60, min: 10, max: 300},
        basePrice: 24000,
        refCapacity: 120,
        refSpeed: 820,
        cars: {min: 1, max: 1},
    },
};

/** Upkeep per minute as share of the vehicle price. */
export const VEHICLE_UPKEEP_SHARE = 0.0008;
/** Vehicles in the depot only cost this share of their upkeep. */
export const STORED_UPKEEP = 0.3;
/** Max. number of stops of one line. */
export const MAX_LINE_STOPS = 8;
/** Share of the vehicle price that is paid back when it is sold. */
export const VEHICLE_REFUND = 0.5;

// Time and technology. Every city has its own date, it starts in START_YEAR when the city is founded.

export const START_YEAR = 2005;
/** Real minutes per game year. The years pass faster than the days, otherwise the technology would hardly change. */
export const YEAR_MINUTES = 30;
/** The technology doesn't get better after this year. */
export const LAST_TECH_YEAR = 2060;
/** The lowest consumption that manufacturers can build goes down by this share per year. */
export const TECH_PROGRESS = 0.008;

/** Energy prices per unit and how they change per year (0.01 = 1 % more expensive every year). */
export const ENERGY = {
    diesel: {price: 1.6, trend: 0.012, unit: "l"},
    power: {price: 0.25, trend: -0.005, unit: "kWh"},
    coal: {price: 0.3, trend: 0.015, unit: "kg"},
    kerosene: {price: 0.9, trend: 0.012, unit: "kg"},
    hydrogen: {price: 2.6, trend: -0.02, unit: "kg"},
};
/** Kilometers that count for the energy of one cell, bigger than the cell so the running costs matter. */
export const ENERGY_KM_PER_CELL = 0.045;

// Drives per vehicle type.
// year: available from (0 = always). energy: key of ENERGY. consumption: range for tenders, per km in the
// unit of the energy, ref: the consumption that counts as normal for the price.
// maxSpeed, price: ranges for tenders if they differ from TENDER_LIMITS. refSpeed: normal speed for the price.
// priceFactor: on the price of a design. upkeep: factor on the vehicle upkeep.
// trackUpkeep: overhead line, guideway or tube, per cell of the route and minute.
// emissions: exhaust per km (diesel bus = 1), counts in the city for buses and trains.
// noise: 0 (silent) .. 1.5. tourists: extra share of tourists that want to ride. capacity: factor on the seats.
// power: MW of an electric vehicle (trains per car), the other energies need a place at a fuel depot.
// body: own models instead of the normal cab and cars, no double deck then.
export const DRIVES = {
    bus: {
        diesel: {year: 0, energy: "diesel", consumption: [0.2, 0.6], ref: 0.38, emissions: 1, noise: 1},
        electric: {
            year: 2010,
            energy: "power",
            power: 2,
            consumption: [0.6, 1.8],
            ref: 1.2,
            maxSpeed: [50, 100],
            priceFactor: 1.5,
            emissions: 0,
            noise: 0.3,
        },
    },
    train: {
        steam: {
            year: 0,
            energy: "coal",
            consumption: [8, 30],
            ref: 18,
            maxSpeed: [50, 140],
            refSpeed: 100,
            priceFactor: 0.8,
            upkeep: 1.6,
            emissions: 3,
            noise: 1.4,
            tourists: 1,
            body: "steam",
        },
        diesel: {
            year: 0,
            energy: "diesel",
            consumption: [0.8, 4],
            ref: 1.6,
            maxSpeed: [80, 200],
            priceFactor: 0.9,
            upkeep: 1.2,
            emissions: 2,
            noise: 1.1,
        },
        electric: {
            year: 0,
            energy: "power",
            power: 1.5,
            consumption: [5, 25],
            ref: 10,
            trackUpkeep: 0.03,
            emissions: 0,
            noise: 0.5,
        },
        battery: {
            year: 2018,
            energy: "power",
            power: 1.5,
            consumption: [6, 28],
            ref: 12,
            maxSpeed: [80, 180],
            priceFactor: 1.3,
            emissions: 0,
            noise: 0.4,
        },
        maglev: {
            year: 2025,
            energy: "power",
            power: 4,
            consumption: [15, 45],
            ref: 30,
            maxSpeed: [250, 500],
            refSpeed: 400,
            price: [12000, 60000],
            priceFactor: 2,
            trackUpkeep: 0.25,
            emissions: 0,
            noise: 0.4,
            body: "maglev",
        },
        hyperloop: {
            year: 2040,
            energy: "power",
            power: 5,
            consumption: [8, 30],
            ref: 18,
            maxSpeed: [500, 1100],
            refSpeed: 800,
            price: [20000, 90000],
            priceFactor: 2.5,
            trackUpkeep: 0.5,
            emissions: 0,
            noise: 0.1,
            capacity: 0.5,
            body: "hyperloop",
        },
    },
    plane: {
        kerosene: {year: 0, energy: "kerosene", consumption: [1.5, 7], ref: 4, emissions: 1, noise: 1},
        hydrogen: {
            year: 2035,
            energy: "hydrogen",
            consumption: [0.5, 2.5],
            ref: 1.4,
            maxSpeed: [400, 850],
            priceFactor: 1.4,
            capacity: 0.85,
            emissions: 0.1,
            noise: 0.9,
        },
        electric: {
            year: 2028,
            energy: "power",
            power: 10,
            consumption: [4, 20],
            ref: 11,
            maxSpeed: [250, 600],
            refSpeed: 450,
            priceFactor: 1.5,
            emissions: 0,
            noise: 0.3,
            // electric propellers on the straight wing, the batteries only fit into bigger planes over the years
            engine: "eprop",
            wing: 2,
            fuselages: {2028: 1, 2038: 2, 2045: 3},
        },
    },
};

/** Efficiency classes: energy costs per seat and km compared to a normal vehicle of the type. */
export const EFFICIENCY_CLASSES = [
    ["A+", 0.45],
    ["A", 0.65],
    ["B", 0.85],
    ["C", 1.05],
    ["D", 1.3],
    ["E", Infinity],
];

// Manufacturers. quality makes vehicles faster and more economical, priceFactor more expensive.
// series: names for new designs from tenders.

export const MANUFACTURERS = {
    mercedas: {
        name: "Mercedas-Benz",
        types: ["bus"],
        drives: ["diesel", "electric"],
        quality: 1.1,
        priceFactor: 1.2,
        series: ["Citara", "Intouro"],
        colors: ["#e8ecff", "#2c3a63", "#8c97c2"],
        fronts: [2, 3],
    },
    mam: {
        name: "MAM",
        types: ["bus"],
        drives: ["diesel", "electric"],
        quality: 1.0,
        priceFactor: 1.05,
        series: ["Lion's Town", "Lion's Intercity"],
        colors: ["#e8ecff", "#e8534a", "#05060c"],
        fronts: [1, 2],
    },
    solarix: {
        name: "Solarix",
        types: ["bus"],
        drives: ["diesel", "electric"],
        quality: 0.95,
        priceFactor: 0.9,
        series: ["Urbina", "Trollina"],
        colors: ["#5be8c4", "#e8ecff", "#2f6fb5"],
        fronts: [3],
    },
    adk: {
        name: "ADK",
        types: ["bus"],
        drives: ["diesel", "electric"],
        quality: 0.95,
        priceFactor: 1.0,
        series: ["Envira", "Envira City"],
        colors: ["#e8534a", "#ffbf3c", "#05060c"],
        fronts: [1],
    },
    volvu: {
        name: "Volvu",
        types: ["bus"],
        drives: ["diesel", "electric"],
        quality: 1.05,
        priceFactor: 1.1,
        series: ["7900", "8900"],
        colors: ["#4aa8ff", "#e8ecff", "#2c3a63"],
        fronts: [2],
    },
    siemenz: {
        name: "Siemenz",
        types: ["train"],
        drives: ["diesel", "electric", "battery", "maglev"],
        quality: 1.1,
        priceFactor: 1.2,
        series: ["Desira", "Velara", "Mireo"],
        colors: ["#e8ecff", "#e8534a", "#4a5d96"],
        fronts: [1, 3],
    },
    alstrom: {
        name: "Alstrom",
        types: ["train"],
        drives: ["diesel", "electric", "battery"],
        quality: 1.0,
        priceFactor: 1.05,
        series: ["Coradio", "Avelio"],
        colors: ["#e8ecff", "#4aa8ff", "#2c3a63"],
        fronts: [2, 3],
    },
    stadtler: {
        name: "Stadtler",
        types: ["train"],
        drives: ["diesel", "electric", "battery"],
        quality: 1.05,
        priceFactor: 0.95,
        series: ["FLIRK", "KISZ"],
        colors: ["#ffbf3c", "#e8ecff", "#05060c"],
        fronts: [2],
    },
    bombardiere: {
        name: "Bombardiere",
        types: ["train"],
        drives: ["diesel", "electric"],
        quality: 0.95,
        priceFactor: 0.9,
        series: ["Talant", "Twindex"],
        colors: ["#e8534a", "#e8ecff", "#8c97c2"],
        fronts: [1],
    },
    henschell: {
        name: "Henschell",
        types: ["train"],
        drives: ["steam"],
        quality: 0.9,
        priceFactor: 0.85,
        series: ["BR 01", "BR 23", "BR 78"],
        colors: ["#05060c", "#e8534a", "#ffbf3c"],
        fronts: [1],
    },
    hyperlup: {
        name: "Hyperlup One",
        types: ["train"],
        drives: ["hyperloop"],
        quality: 1.05,
        priceFactor: 1.1,
        series: ["Pod", "Capsule"],
        colors: ["#e8ecff", "#8c97c2", "#5be8c4"],
        fronts: [1],
    },
    airbuzz: {
        name: "Airbuzz",
        types: ["plane"],
        drives: ["kerosene", "hydrogen", "electric"],
        quality: 1.05,
        priceFactor: 1.1,
        series: ["A322", "A222"],
        colors: ["#e8ecff", "#2c3a63", "#4aa8ff"],
        fronts: [1],
    },
    boeling: {
        name: "Boeling",
        types: ["plane"],
        drives: ["kerosene", "electric"],
        quality: 1.0,
        priceFactor: 1.05,
        series: ["738", "788"],
        colors: ["#e8ecff", "#4aa8ff", "#8c97c2"],
        fronts: [1],
    },
    embraero: {
        name: "Embraero",
        types: ["plane"],
        drives: ["kerosene", "hydrogen", "electric"],
        quality: 1.0,
        priceFactor: 0.9,
        series: ["E197", "E177"],
        colors: ["#e8ecff", "#5be8c4", "#2c3a63"],
        fronts: [1, 2],
    },
    atb: {
        name: "ATB",
        types: ["plane"],
        drives: ["kerosene", "electric"],
        quality: 0.95,
        priceFactor: 0.8,
        series: ["72", "42"],
        colors: ["#e8ecff", "#ffbf3c", "#e8534a"],
        fronts: [2],
    },
};

// Vehicles on the market, based on real vehicles. year: on the market from (0 = from the start).
// bus layout: segments from back to front (w = window, d = door, r = wheel), roof parts per segment index.
// train layout: front style, double deck, roof part. plane layout: fuselage, nose, wing, engine, fin.

export const VEHICLE_CATALOG = {
    citara: {
        type: "bus",
        manufacturer: "mercedas",
        drive: "diesel",
        name: "Citara",
        maxSpeed: 80,
        consumption: 0.38,
        price: 2300,
        layout: {front: 2, rear: 1, segments: "rwwdwwrwd", roof: {3: "ac"}},
    },
    lions_town: {
        type: "bus",
        manufacturer: "mam",
        drive: "diesel",
        name: "Lion's Town",
        maxSpeed: 82,
        consumption: 0.36,
        price: 2150,
        layout: {front: 1, rear: 2, segments: "rwdwwrwd", roof: {2: "ac", 5: "ac"}},
    },
    urbina: {
        type: "bus",
        manufacturer: "solarix",
        drive: "electric",
        year: 2012,
        name: "Urbina 12 electric",
        maxSpeed: 75,
        consumption: 1.15,
        price: 3500,
        layout: {front: 3, rear: 1, segments: "rwdwwrwd", roof: {}},
    },
    envira: {
        type: "bus",
        manufacturer: "adk",
        drive: "diesel",
        name: "Envira 400",
        maxSpeed: 72,
        consumption: 0.45,
        price: 2900,
        layout: {front: 1, rear: 2, segments: "rwwwrd", doubleDecker: true, roof: {}},
    },
    volvu_7900: {
        type: "bus",
        manufacturer: "volvu",
        drive: "diesel",
        year: 2011,
        name: "7900 Hybrid",
        maxSpeed: 80,
        consumption: 0.31,
        price: 2250,
        layout: {front: 2, rear: 1, segments: "rwdwrwd", roof: {3: "ac"}},
    },
    desira: {
        type: "train",
        manufacturer: "siemenz",
        drive: "electric",
        name: "Desira",
        maxSpeed: 140,
        consumption: 9.5,
        price: 5200,
        layout: {front: 1, roof: null},
    },
    coradio: {
        type: "train",
        manufacturer: "alstrom",
        drive: "diesel",
        name: "Coradio Lynt",
        maxSpeed: 120,
        consumption: 1.4,
        price: 4300,
        layout: {front: 2, roof: "ac"},
    },
    flirk: {
        type: "train",
        manufacturer: "stadtler",
        drive: "electric",
        name: "FLIRK",
        maxSpeed: 160,
        consumption: 10,
        price: 5600,
        layout: {front: 2, roof: null},
    },
    twindex: {
        type: "train",
        manufacturer: "bombardiere",
        drive: "electric",
        year: 2008,
        name: "Twindex",
        maxSpeed: 160,
        consumption: 12.5,
        price: 6400,
        layout: {front: 1, roof: null, doubleDecker: true},
    },
    velara: {
        type: "train",
        manufacturer: "siemenz",
        drive: "electric",
        name: "Velara",
        maxSpeed: 300,
        consumption: 18,
        price: 14000,
        layout: {front: 3, roof: null},
    },
    ecitara: {
        type: "bus",
        manufacturer: "mercedas",
        drive: "electric",
        year: 2018,
        name: "eCitara",
        maxSpeed: 80,
        consumption: 1.1,
        price: 3700,
        layout: {front: 2, rear: 1, segments: "rwwdwwrwd", roof: {3: "ac"}},
    },
    volvu_7900e: {
        type: "bus",
        manufacturer: "volvu",
        drive: "electric",
        year: 2014,
        name: "7900 Electric",
        maxSpeed: 80,
        consumption: 1.2,
        price: 3300,
        layout: {front: 2, rear: 1, segments: "rwdwrwd", roof: {}},
    },
    lions_town_e: {
        type: "bus",
        manufacturer: "mam",
        drive: "electric",
        year: 2020,
        name: "Lion's Town E",
        maxSpeed: 80,
        consumption: 1.0,
        price: 3500,
        layout: {front: 1, rear: 2, segments: "rwdwwrwd", roof: {2: "ac"}},
    },
    br01: {
        type: "train",
        manufacturer: "henschell",
        drive: "steam",
        name: "BR 01",
        maxSpeed: 120,
        consumption: 20,
        price: 3800,
        layout: {front: 1, roof: null},
    },
    mirea: {
        type: "train",
        manufacturer: "siemenz",
        drive: "battery",
        year: 2019,
        name: "Mirea Plus B",
        maxSpeed: 140,
        consumption: 11,
        price: 6900,
        layout: {front: 1, roof: "ac"},
    },
    transrabid: {
        type: "train",
        manufacturer: "siemenz",
        drive: "maglev",
        year: 2025,
        name: "Transrabid 09",
        maxSpeed: 430,
        consumption: 32,
        price: 26000,
        layout: {front: 1, roof: null},
    },
    hyperlup_pod: {
        type: "train",
        manufacturer: "hyperlup",
        drive: "hyperloop",
        year: 2040,
        name: "Hyperlup Pod",
        maxSpeed: 1000,
        consumption: 18,
        price: 40000,
        layout: {front: 1, roof: null},
    },
    atb_72: {
        type: "plane",
        manufacturer: "atb",
        drive: "kerosene",
        name: "72-600",
        maxSpeed: 510,
        consumption: 2.4,
        price: 15000,
        layout: {fuselage: 1, nose: 2, wing: 2, engine: "prop", fin: 2},
    },
    e197: {
        type: "plane",
        manufacturer: "embraero",
        drive: "kerosene",
        year: 2019,
        name: "E197-E2",
        maxSpeed: 830,
        consumption: 3.6,
        price: 22000,
        layout: {fuselage: 2, nose: 1, wing: 1, engine: "jet", fin: 1},
    },
    a322: {
        type: "plane",
        manufacturer: "airbuzz",
        drive: "kerosene",
        year: 2016,
        name: "A322neo",
        maxSpeed: 840,
        consumption: 4.4,
        price: 31000,
        layout: {fuselage: 3, nose: 1, wing: 1, engine: "jet", fin: 1},
    },
    boeling_738: {
        type: "plane",
        manufacturer: "boeling",
        drive: "kerosene",
        name: "738-800",
        maxSpeed: 840,
        consumption: 4.7,
        price: 29000,
        layout: {fuselage: 3, nose: 1, wing: 1, engine: "jet", fin: 1},
    },
    energio: {
        type: "plane",
        manufacturer: "embraero",
        drive: "electric",
        year: 2028,
        name: "Energio 19",
        maxSpeed: 450,
        consumption: 9,
        price: 21000,
        layout: {fuselage: 1, nose: 2, wing: 2, engine: "eprop", fin: 2},
    },
    zero_h: {
        type: "plane",
        manufacturer: "airbuzz",
        drive: "hydrogen",
        year: 2035,
        name: "ZERO-H",
        maxSpeed: 780,
        consumption: 1.3,
        price: 38000,
        layout: {fuselage: 2, nose: 1, wing: 1, engine: "jet", fin: 1},
    },
    e_fen: {
        type: "plane",
        manufacturer: "airbuzz",
        drive: "electric",
        year: 2045,
        name: "E-Fen 180",
        maxSpeed: 580,
        consumption: 13,
        price: 52000,
        layout: {fuselage: 3, nose: 1, wing: 2, engine: "eprop", fin: 2},
    },
};

// Capacity of the vehicle parts
export const BUS_SEGMENT_CAPACITY = {w: 12, d: 6, r: 9};
export const DOUBLE_DECK_FACTOR = 1.8;
export const TRAIN_CAR_CAPACITY = {single: 80, double: 140};
export const PLANE_CAPACITY = {1: 70, 2: 120, 3: 180};

// Tenders

/** Fee for a tender. */
export const TENDER_FEE = 500;
/** Seconds until the manufacturers answer a tender. */
export const TENDER_SECONDS = 60;
/** Number of offers per tender (at most one per manufacturer of the type). */
export const TENDER_OFFERS = 3;
/**
 * Allowed wishes per vehicle type, the seats come from the parts the player puts together.
 * The consumption depends on the drive (see DRIVES), the drive can also change the other ranges.
 */
export const TENDER_LIMITS = {
    bus: {maxSpeed: [50, 120], price: [800, 8000]},
    train: {maxSpeed: [80, 320], price: [2000, 25000]},
    plane: {maxSpeed: [400, 900], price: [8000, 60000]},
};
/** Number of body segments of a bus. */
export const BUS_SEGMENTS = [4, 11];
/** Chance that a manufacturer changes a detail of the wished vehicle (roof equipment, rear). */
export const TENDER_VARIATION = 0.5;

// Timetables and passengers in normal play

/** Game minutes per real second, a game day takes 24 real minutes. */
export const GAME_MINUTES_PER_SECOND = 1;
/** Default timetable of a new line: from hour, departure interval in game minutes. */
export const DEFAULT_TIMETABLE = [
    {from: 0, interval: 30},
    {from: 6, interval: 10},
    {from: 20, interval: 20},
];
export const TIMETABLE_INTERVAL = [2, 120];
export const MAX_TIMETABLE_ROWS = 8;
/** Demand per hour of the day, as factor (rush hours in the morning and afternoon). */
export const HOURLY_DEMAND = [
    0.1, 0.05, 0.05, 0.05, 0.1, 0.3, 0.8, 1.4, 1.5, 0.9, 0.7, 0.7, 0.8, 0.8, 0.7, 0.8, 1.2, 1.5, 1.3, 0.9, 0.6, 0.4,
    0.3, 0.2,
];
/** Riders per hour per capacity point of the buildings near the stops (at the default price). */
export const RIDERSHIP = 0.03;
/** Fewer people take a line that runs rarely: (reference / interval) ^ 0.5, at most 1. */
export const FREQUENCY_REFERENCE = 15;
/** Buildings within this many cells of a stop use the line. */
export const CATCHMENT_RADIUS = 5;
/**
 * Fast vehicles bring more riders and they pay more: (speed / refSpeed of the type) ^ exponent, within
 * [min, max], on the demand and on the price that counts as fair.
 */
export const SPEED_DEMAND = {exponent: 0.3, min: 0.8, max: 2};
/** How strong the demand reacts to the ticket price: (default / price) ^ elasticity. */
export const PRICE_ELASTICITY = 0.9;
/** Tourists come from the destinations near the stops, a drive or an event can make them want to ride more. */
export const TOURIST_CATEGORY = "destination";

// Satisfaction of the passengers, 0..1. The parts are added to the base:
// quiet and clean vehicles, air condition, a fair price, enough seats. Exhaust in the whole city lowers it.
export const SATISFACTION = {
    base: 0.35,
    quiet: 0.15,
    clean: 0.15,
    comfort: 0.1,
    price: 0.15,
    crowding: 0.3,
    pollution: 0.25,
    // friendliness and punctuality of the staff, each 0.5 above normal
    crew: 0.15,
    // what the public thinks of the company, 0.5 is normal
    opinion: 0.3,
};
/** Conductors and cabin crews check the tickets, more people pay. */
export const FARE_CHECK = 0.1;
/** Riders depend on the satisfaction: demand * (min + range * satisfaction). */
export const SATISFACTION_DEMAND = {min: 0.6, range: 0.8};
/** Exhaust of buses and trains (departures per game day * cells * emissions) that means the worst air. */
export const POLLUTION_SCALE = 40000;
/** At the worst air the buildings bring this share less income, nobody wants to live there. */
export const POLLUTION_INCOME_MALUS = 0.15;

/** The parks in their sizes, they count the same for tasks and visitors. */
export const PARKS = ["park_small", "park", "park_large"];

// Random events. Every slot of EVENT_SLOT_MINUTES has the chance EVENT_CHANCE for an event.
// minutes: how long the effects last (real minutes = game hours). money: paid once when it starts.
// effects: {key, value, type?, drives?, energy?, ac?}, see shared/events.js for the keys.
// requires: the city needs this for the event to happen. quest: goal with time limit, reward or penalty.
// The texts are in the language files (events.<kind>).

export const EVENT_SLOT_MINUTES = 30;
export const EVENT_CHANCE = 0.6;
/** No events in the first slot of a new city. */
export const EVENT_GRACE_SLOTS = 1;
/** After a long time offline only this many slots are rolled, so the player isn't flooded with events. */
export const EVENT_CATCH_UP = 2;
/** The same kind of event comes again at the earliest after this many minutes (game hours). */
export const EVENT_REPEAT_MINUTES = 240;
/** Countries that can visit the city. */
export const VISITORS = ["japan", "france", "brazil", "canada", "india", "norway", "kenya", "mexico"];

export const EVENTS = {
    riot: {
        weight: 2,
        minutes: 15,
        requires: "lines",
        effects: [
            {key: "upkeep", value: 1.3},
            {key: "satisfaction", value: -0.1},
        ],
    },
    noise_protest: {
        weight: 2,
        minutes: 40,
        requires: "noisy",
        effects: [{key: "satisfaction", value: -0.15}],
        // half of the loud vehicles have to go, then the protest ends
        quest: {goal: "noisy", share: 0.5, minutes: 40, reward: 2500, endsEvent: true},
    },
    price_protest: {
        weight: 2,
        minutes: 30,
        requires: "expensive",
        effects: [{key: "demand", value: 0.8}],
        quest: {goal: "price", target: 1, minutes: 20, reward: 1500, endsEvent: true},
    },
    clean_mandate: {
        weight: 2,
        minutes: 0,
        requires: "dirtyBuses",
        quest: {goal: "cleanBuses", target: 0.5, minutes: 90, reward: 6000, penalty: 4000},
    },
    ev_subsidy: {
        weight: 1,
        minutes: 30,
        requires: "cleanTech",
        effects: [{key: "vehiclePrice", value: 0.7, drives: ["electric", "battery", "hydrogen"]}],
    },
    carbon_tax: {
        weight: 1,
        minutes: 60,
        effects: [
            {key: "energy", value: 1.4, energy: "diesel"},
            {key: "energy", value: 1.4, energy: "coal"},
            {key: "energy", value: 1.4, energy: "kerosene"},
        ],
    },
    investor: {
        weight: 2,
        minutes: 60,
        money: 5000,
        effects: [{key: "income", value: 0.95}],
    },
    growth_investor: {
        weight: 1,
        minutes: 0,
        requires: "riders",
        quest: {goal: "riders", growth: 1.3, minutes: 60, reward: 8000},
    },
    state_visit: {
        weight: 2,
        minutes: 30,
        requires: "lines",
        effects: [{key: "tourists", value: 1.6}],
        quest: {goal: "satisfaction", target: 0.6, minutes: 30, reward: 4000},
    },
    city_festival: {
        weight: 2,
        minutes: 20,
        requires: "lines",
        effects: [{key: "demand", value: 1.3}],
    },
    railway_day: {
        weight: 1,
        minutes: 30,
        requires: "trainStation",
        effects: [{key: "tourists", value: 1.5, drives: ["steam"]}],
        quest: {goal: "steam", target: 1, minutes: 30, reward: 3000},
    },
    oil_crisis: {
        weight: 1,
        minutes: 45,
        effects: [
            {key: "energy", value: 1.7, energy: "diesel"},
            {key: "energy", value: 1.7, energy: "kerosene"},
        ],
    },
    heatwave: {
        weight: 1,
        minutes: 30,
        requires: "lines",
        effects: [{key: "satisfaction", value: -0.2, ac: false}],
    },
    competitor_strike: {
        weight: 1,
        minutes: 20,
        requires: "lines",
        effects: [{key: "demand", value: 1.25}],
    },
    // weather, culture and technology
    storm: {
        weight: 2,
        minutes: 20,
        requires: "lines",
        effects: [
            {key: "demand", value: 0.75},
            {key: "upkeep", value: 1.15},
        ],
    },
    snow_chaos: {
        weight: 1,
        minutes: 25,
        requires: "lines",
        effects: [{key: "demand", value: 0.6, type: "bus"}],
    },
    concert: {
        weight: 2,
        minutes: 20,
        requires: "lines",
        effects: [
            {key: "demand", value: 1.3},
            {key: "tourists", value: 1.3},
        ],
        quest: {goal: "satisfaction", target: 0.55, minutes: 20, reward: 2000},
    },
    tourism_fair: {
        weight: 1,
        minutes: 40,
        requires: "lines",
        effects: [{key: "tourists", value: 1.4}],
        quest: {goal: "stops", growth: 1, plus: 2, minutes: 40, reward: 3500},
    },
    marathon: {
        weight: 1,
        minutes: 15,
        requires: "lines",
        effects: [{key: "demand", value: 0.5, type: "bus"}],
    },
    power_outage: {
        weight: 1,
        minutes: 15,
        requires: "electricVehicles",
        effects: [{key: "demand", value: 0.4, drives: ["electric", "battery", "maglev", "hyperloop"]}],
    },
    cyber_attack: {
        weight: 1,
        minutes: 25,
        requires: "lines",
        newspaper: true,
        effects: [
            {key: "income", value: 0.8},
            {key: "opinion", value: -0.03},
        ],
        responses: {
            payRansom: {cost: 3000, endsEvent: true, effects: [{key: "opinion", value: -0.02}]},
            experts: {cost: 1500, effects: [{key: "opinion", value: 0.02}]},
            ignore: {},
        },
    },
    // the newspaper reports these, the player can answer: cost, a change of the company policy, effects that
    // last RESPONSE_MINUTES, or ending the event
    strike: {
        weight: 5,
        minutes: 20,
        requires: "unhappyStaff",
        newspaper: true,
        effects: [
            {key: "demand", value: 0.3},
            {key: "satisfaction", value: -0.15},
            {key: "opinion", value: -0.05},
        ],
        responses: {
            raise: {policy: {wage: 10}, endsEvent: true},
            negotiate: {cost: 2000, endsEvent: true, effects: [{key: "morale", value: 0.1}]},
            ignore: {
                effects: [
                    {key: "opinion", value: -0.05},
                    {key: "morale", value: -0.1},
                ],
            },
        },
    },
    accident: {
        weight: 3,
        minutes: 20,
        requires: "unsafeDrivers",
        newspaper: true,
        effects: [
            {key: "satisfaction", value: -0.1},
            {key: "opinion", value: -0.06},
        ],
        money: -1500,
        responses: {
            compensate: {cost: 3000, effects: [{key: "opinion", value: 0.06}]},
            blameDriver: {
                effects: [
                    {key: "opinion", value: 0.02},
                    {key: "morale", value: -0.12},
                ],
            },
            ignore: {effects: [{key: "opinion", value: -0.04}]},
        },
    },
    praise: {
        weight: 2,
        minutes: 30,
        requires: "friendlyStaff",
        newspaper: true,
        effects: [
            {key: "satisfaction", value: 0.05},
            {key: "opinion", value: 0.04},
        ],
        responses: {
            thankStaff: {cost: 500, effects: [{key: "morale", value: 0.1}]},
            advertise: {cost: 1500, effects: [{key: "demand", value: 1.1}]},
        },
    },
    complaint: {
        weight: 2,
        minutes: 30,
        requires: "rudeStaff",
        newspaper: true,
        effects: [
            {key: "satisfaction", value: -0.05},
            {key: "opinion", value: -0.03},
        ],
        responses: {
            training: {cost: 1500, endsEvent: true},
            statement: {effects: [{key: "opinion", value: 0.02}]},
            ignore: {effects: [{key: "opinion", value: -0.02}]},
        },
    },
    crime_wave: {
        weight: 2,
        minutes: 30,
        requires: "noSecurity",
        newspaper: true,
        effects: [
            {key: "demand", value: 0.9},
            {key: "opinion", value: -0.05},
        ],
        responses: {
            moreSecurity: {policy: {security: 1}, endsEvent: true},
            statement: {effects: [{key: "opinion", value: 0.02}]},
        },
    },
    security_protest: {
        weight: 2,
        minutes: 30,
        requires: "tooMuchSecurity",
        newspaper: true,
        effects: [
            {key: "opinion", value: -0.05},
            {key: "satisfaction", value: -0.05},
        ],
        responses: {
            lessSecurity: {policy: {security: -1}, endsEvent: true},
            counterStory: {cost: 2500, endsEvent: true, effects: [{key: "opinion", value: 0.03}]},
            ignore: {effects: [{key: "opinion", value: -0.03}]},
        },
    },
    // the newspaper finds out about the lobbying of the company, and promises to politicians: they only come
    // from what the player does, not by chance
    lobby_report: {
        weight: 0,
        minutes: 30,
        newspaper: true,
        effects: [{key: "opinion", value: -0.06}],
        responses: {
            counterStory: {cost: 3000, endsEvent: true, effects: [{key: "opinion", value: 0.03}]},
            statement: {effects: [{key: "opinion", value: 0.02}]},
            ignore: {effects: [{key: "opinion", value: -0.03}]},
        },
    },
    promise: {weight: 0, minutes: 0},
    ban_debate: {
        weight: 1,
        minutes: 30,
        requires: "manyBans",
        newspaper: true,
        effects: [{key: "opinion", value: -0.04}],
        responses: {
            defend: {
                effects: [
                    {key: "opinion", value: 0.02},
                    {key: "morale", value: -0.05},
                ],
            },
            counterStory: {cost: 2500, endsEvent: true, effects: [{key: "opinion", value: 0.03}]},
            ignore: {},
        },
    },
};
/** How long the effects of an answer to the newspaper last. */
export const RESPONSE_MINUTES = 60;

// Company policy: what applies in the whole company
export const POLICY = {
    // wages in percent above or below the normal wage
    wage: {min: -30, max: 30},
    bans: ["smoking", "alcohol", "drugs", "food", "pets"],
    security: {min: 0, max: 3},
};
// what the public thinks of a ban (some are liked, too many are not) and of the security level 0..3:
// none brings fear and crime, too much feels like a police state
// from which level of the headquarters the company decides this part of its policy, without headquarters
// the normal policy stays
export const POLICY_LEVELS = {wage: 1, bans: 2, security: 3};
export const BAN_OPINION = {smoking: 0.03, alcohol: 0.01, drugs: 0.06, food: -0.03, pets: -0.04};
export const MANY_BANS = 3;
export const SECURITY_OPINION = [-0.06, 0, 0.03, -0.08];
/** Mood of the staff: normal, per percent of wage, per ban (they have to watch it). Below strike it strikes. */
export const MORALE = {base: 0.6, perWage: 0.015, perBan: 0.02, strike: 0.35};

// Company logo
export const LOGO_SIZE = 16;
/** Number of colors of the logo, the colors are in theme.css (--color-logo-0 ...). */
export const LOGO_COLORS = 16;

// Stability test

/** Length of one simulation tick in seconds. */
export const SIM_TICK = 0.25;
export const TEST_SECONDS = 180;
/** The defender loses as soon as the total health drops below this share. */
export const HEALTH_THRESHOLD = 0.6;
/** Passenger budget of the attacker (PvP) and in the solo test. */
export const PASSENGER_BUDGET = 600;
export const GROUP_SIZES = [10, 25, 50];

/** Walking speed in cells per second. */
export const WALK_SPEED = 0.6;
/** Extra time for getting on a vehicle, so the router doesn't change lines for nothing. */
export const TRANSFER_SECONDS = 4;
/** How long a vehicle stays at a stop. */
export const STOP_SECONDS = 2;
/** Passengers start to get annoyed after waiting this long at a stop. */
export const WAIT_GRACE_SECONDS = 10;
/** Max. number of groups an attacker can place in one test. */
export const MAX_GROUPS = 200;
/** A started test has to be finished within this many minutes. */
export const TEST_TIMEOUT_MINUTES = 15;

// Health loss
/** Per second and passenger above the capacity of a building. */
export const OVERLOAD_DAMAGE = 0.05;
/** Per second and impatience for every passenger that waits longer than its patience at a stop. */
export const WAIT_DAMAGE = 0.08;
/** Per second the passenger arrives too late (times impatience), goes to the transport network. */
export const LATE_DAMAGE = 0.35;
/** fun = 1 reduces the health loss by this share. */
export const FUN_DAMPING = 0.6;
/** Weight of a building in the total health, multiplied with its max. health. */
export const HEALTH_WEIGHTS = {transport: 3, destination: 2, city: 0.5, infrastructure: 1};
/** The transport network as a whole is a system too, its max. health is this share of all buildings. */
export const NETWORK_HEALTH_SHARE = 1;

// spread: seconds over which a group appears, dwell: seconds they stay at the destination.
// airportChance: share of the group that arrives at the airport instead of the clicked place.
export const PASSENGERS = {
    commuter: {cost: 1, patience: 45, impatience: 1, dwell: 20, spread: 20},
    tourist: {cost: 2, patience: 70, impatience: 1, dwell: 40, spread: 20, airportChance: 0.5},
    fans: {cost: 1.5, patience: 40, impatience: 1.5, dwell: 60, spread: 0},
    business: {cost: 4, patience: 25, impatience: 4, dwell: 15, spread: 10},
};

// Rewards
export const PVP_WIN_MONEY = 3000;
export const PVP_WIN_RATING = 25;
export const PVP_LOSS_RATING = 15;
export const DEFENSE_MONEY = 1000;
/** A player can't attack the same city again for this many hours. */
export const ATTACK_COOLDOWN_HOURS = 12;
/** Max. rating difference for the matchmaking, it is widened if nobody is found. */
export const MATCH_RATING_RANGE = 200;
/** The opponent is picked randomly from this many players with the closest city value. */
export const MATCH_POOL_SIZE = 5;

// City generation

/** Length of the main roads from the center, in cells. */
export const CITYGEN_MAIN_ROAD = [10, 22];
/** Distance between side roads along a main road. */
export const CITYGEN_SIDE_ROAD_GAP = [3, 6];
export const CITYGEN_SIDE_ROAD = [3, 8];
/** Chance that a free cell next to a road gets a zone. */
export const CITYGEN_ZONE_CHANCE = 0.75;
/** A road counts as supplied when a substation reaches this many cells beyond it, for the houses at its side. */
export const CITYGEN_SUPPLY_MARGIN = 1.5;
/** Zones closer to the center than this are mostly commercial. */
export const CITYGEN_COMMERCIAL_RADIUS = 7;
/** Chance for a commercial zone inside and outside of the radius above. */
export const CITYGEN_COMMERCIAL_CHANCE = {center: 0.75, outside: 0.15};
/** Chance for a small house instead of a residential building outside the center, or a small shop. */
export const CITYGEN_SMALL_CHANCE = 0.15;
/** Preferred distance of the power plant from the center. */
export const CITYGEN_PLANT_DISTANCE = 8;

// Research and the own vehicles of the lab
// cost: money, minutes: real minutes, requires: techs before. unlocks: per vehicle type the parts of the
// builder (see shared/parts.js), stacking allows a second floor. bonus: for every own design, speed and
// consumption as share (+0.1 = 10 % more), buildCost and buildTime for the production.
export const RESEARCH = {
    bus_body: {
        cost: 2500,
        minutes: 3,
        requires: [],
        unlocks: {
            bus: {
                parts: [
                    "bus_cab_1",
                    "bus_body",
                    "bus_window",
                    "bus_door",
                    "bus_rear_1",
                    "bus_wheel",
                    "diesel_engine",
                    "bus_seats",
                    "bus_standing",
                ],
            },
        },
    },
    bus_styling: {
        cost: 3000,
        minutes: 5,
        requires: ["bus_body"],
        unlocks: {bus: {parts: ["bus_cab_2", "bus_cab_3", "bus_rear_2"]}},
    },
    double_deck: {cost: 5000, minutes: 8, requires: ["bus_styling"], unlocks: {bus: {stacking: true}}},
    air_condition: {
        cost: 3000,
        minutes: 5,
        requires: ["bus_body"],
        unlocks: {bus: {parts: ["bus_ac"]}, train: {parts: ["train_ac"]}},
    },
    battery_pack: {
        cost: 6000,
        minutes: 8,
        requires: ["bus_body"],
        unlocks: {bus: {parts: ["electric_motor", "bus_battery"]}},
    },
    rail_body: {
        cost: 5000,
        minutes: 6,
        requires: [],
        unlocks: {
            train: {
                parts: [
                    "train_cab_1",
                    "train_body",
                    "train_window",
                    "train_door",
                    "bogie",
                    "diesel_pack",
                    "train_seats",
                    "train_standing",
                ],
            },
        },
    },
    rail_styling: {
        cost: 4000,
        minutes: 6,
        requires: ["rail_body"],
        unlocks: {train: {parts: ["train_cab_2", "train_cab_3"]}},
    },
    bilevel_car: {cost: 6000, minutes: 8, requires: ["rail_styling"], unlocks: {train: {stacking: true}}},
    steam_heritage: {cost: 3500, minutes: 5, requires: ["rail_body"], unlocks: {train: {parts: ["steam_boiler"]}}},
    pantograph: {
        cost: 7000,
        minutes: 10,
        requires: ["rail_body"],
        unlocks: {train: {parts: ["traction_motor", "pantograph"]}},
    },
    traction_battery: {
        cost: 8000,
        minutes: 10,
        requires: ["pantograph", "battery_pack"],
        unlocks: {train: {parts: ["train_battery"]}},
    },
    maglev: {cost: 15000, minutes: 18, requires: ["pantograph"], unlocks: {train: {parts: ["maglev_skid"]}}},
    airframe: {
        cost: 10000,
        minutes: 12,
        requires: [],
        unlocks: {
            plane: {
                parts: [
                    "plane_nose_1",
                    "plane_body",
                    "plane_window",
                    "plane_door",
                    "plane_tail_1",
                    "wing_straight_r",
                    "wing_straight_l",
                    "prop_engine",
                    "landing_gear",
                    "fuel_tank",
                    "plane_seats",
                ],
            },
        },
    },
    turbofan: {
        cost: 9000,
        minutes: 12,
        requires: ["airframe"],
        unlocks: {plane: {parts: ["jet_engine", "plane_nose_2"]}},
    },
    wide_body: {
        cost: 14000,
        minutes: 16,
        requires: ["turbofan"],
        unlocks: {plane: {parts: ["wing_swept_r", "wing_swept_l", "plane_tail_2"]}},
    },
    hydrogen_tank: {cost: 12000, minutes: 14, requires: ["turbofan"], unlocks: {plane: {parts: ["hydrogen_tank"]}}},
    electric_flight: {
        cost: 12000,
        minutes: 14,
        requires: ["airframe", "battery_pack"],
        unlocks: {plane: {parts: ["eprop_engine", "plane_battery"]}},
    },
    efficient_engine: {cost: 5000, minutes: 8, requires: [], bonus: {consumption: -0.1}},
    light_frame: {cost: 6000, minutes: 10, requires: ["efficient_engine"], bonus: {consumption: -0.08, speed: 0.05}},
    aerodynamics: {cost: 6000, minutes: 10, requires: ["light_frame"], bonus: {speed: 0.1}},
    lean_production: {cost: 7000, minutes: 10, requires: [], bonus: {buildCost: -0.15}},
    fast_assembly: {cost: 7000, minutes: 10, requires: ["lean_production"], bonus: {buildTime: -0.3}},
};
/** Each level of the lab researches this much faster. */
export const LAB_SPEED_PER_LEVEL = 0.25;
/** List price of an own design compared with a bought one of the same values. */
export const OWN_DESIGN = {
    // what the material costs, the price of one vehicle never goes below
    material: 0.55,
    // the first one costs this much, every vehicle after it is cheaper (learning curve)
    first: 1.4,
    learning: 0.32,
    // the development of a design before the production
    designFee: 1.5,
    // minutes to build one vehicle of the normal size
    buildMinutes: {bus: 2, train: 5, plane: 8},
    colors: ["#e8ecff", "#2c3a63", "#5be8c4"],
};

/** Real minutes until a vehicle of a manufacturer is delivered, every train car more takes a minute longer. */
export const DELIVERY_MINUTES = {bus: 3, train: 6, plane: 10};
export const DELIVERY_PER_CAR = 1;

// Hotels: the rooms per level and what a night costs normally (fair) at level 1, every level is 20 % more
// luxurious. The price of every room type is set per hotel, the guests rate the friendliness of the staff,
// the cleanliness and what they get for the price.
export const HOTELS = {
    hotel_budget: {
        rooms: {
            dorm: {count: [4, 6, 8], fair: 25},
            single: {count: [6, 8, 10], fair: 40},
            double: {count: [4, 6, 10], fair: 55},
        },
    },
    hotel: {
        rooms: {
            single: {count: [8, 10, 12], fair: 70},
            double: {count: [8, 12, 16], fair: 95},
            family: {count: [2, 4, 6], fair: 130},
        },
    },
    hotel_luxury: {
        rooms: {
            double: {count: [8, 10, 12], fair: 180},
            junior: {count: [3, 5, 8], fair: 260},
            suite: {count: [1, 2, 4], fair: 420},
        },
    },
};
export const HOTEL = {
    luxuryPerLevel: 0.2,
    // share of the rooms taken with a normal rating and price
    occupancy: 0.6,
    maxOccupancy: 0.97,
    priceElasticity: 1.3,
    // money per minute for a room that is taken and costs 1 a night
    income: 0.004,
    // when the staff isn't rated yet
    service: 0.6,
    // weights of friendliness, cleanliness and value in the stars
    weights: {friendliness: 0.35, cleanliness: 0.35, value: 0.3},
    minPrice: 5,
    maxPrice: 5000,
};

// Politics: politicians of the city like the company more with donations, gifts and promises. With the
// majority of them the company can make laws in its favour, the public doesn't like that.
export const POLITICIANS = 5;
export const PARTIES = ["green", "business", "people", "citizens"];
export const POLITICS = {
    // favor 0..1, it fades by this share per minute
    fade: 0.004,
    friend: 0.5,
    donation: {cost: 2000, favor: 0.4, opinion: -0.02, scandal: 0.35},
    gift: {cost: 800, favor: 0.15, opinion: 0, scandal: 0.1},
    promise: {favor: 0.35, broken: -0.5, minutes: 30},
    // the politicians only talk to a company with this many people
    minStaff: 10,
};
// what a promise can be: the fact of the city that has to get there, see shared/events.js
export const PROMISES = [
    {goal: "stops", growth: 1.25, plus: 2},
    {goal: "parks", plus: 1},
    {goal: "riders", growth: 1.2},
    {goal: "staff", plus: 2},
    {goal: "satisfaction", target: 0.55},
];
// laws: they need the majority, cost money and last LAW_MINUTES
export const LAW_MINUTES = 120;
export const LAWS = {
    ev_bonus: {cost: 4000, effects: [{key: "vehiclePrice", value: 0.8, drives: ["electric", "battery", "hydrogen"]}]},
    fuel_tax_cut: {
        cost: 4000,
        effects: [
            {key: "energy", value: 0.8, energy: "diesel"},
            {key: "energy", value: 0.8, energy: "kerosene"},
        ],
    },
    transit_fund: {cost: 6000, effects: [{key: "income", value: 1.15}]},
    wage_subsidy: {cost: 5000, effects: [{key: "upkeep", value: 0.9}]},
};
