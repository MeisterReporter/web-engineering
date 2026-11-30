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
// supply: power plants supply every building within this radius (in cells).
// vehicles: how many vehicles a depot (or airport) can maintain.
// unlock / levelUnlock: conditions that all have to be met, see shared/unlocks.js.
// Possible conditions:
//   {type: "level", min}                       player level (derived from the city value)
//   {type: "value", min}                       city value
//   {type: "money", min}                       current money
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
        needsPower: true,
        unlock: [{type: "level", min: 2}],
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
        needsPower: true,
        unlock: [{type: "building", id: "hotel"}],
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
        needsPower: true,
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
        needsPower: true,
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
        needsPower: true,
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
        needsPower: true,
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
        supply: 18,
        maxLevel: 3,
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
};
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
// speed in cells per second, income: ticket sales per minute, depot: building that maintains the vehicle.

export const VEHICLES = {
    bus: {cost: 1500, upkeep: 1.5, income: 3.5, capacity: 30, speed: 3, depot: "bus_depot", station: "bus"},
    train: {cost: 6000, upkeep: 5, income: 10, capacity: 150, speed: 6, depot: "train_depot", station: "train"},
    plane: {cost: 25000, upkeep: 16, income: 30, capacity: 80, speed: 14, depot: "airport", station: "plane"},
};

/** Max. number of stops of one line. */
export const MAX_LINE_STOPS = 8;
/** Share of the vehicle price that is paid back when it is sold. */
export const VEHICLE_REFUND = 0.5;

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
/** Zones closer to the center than this are mostly commercial. */
export const CITYGEN_COMMERCIAL_RADIUS = 7;
/** Chance for a commercial zone inside and outside of the radius above. */
export const CITYGEN_COMMERCIAL_CHANCE = {center: 0.75, outside: 0.15};
/** Preferred distance of the power plant from the center. */
export const CITYGEN_PLANT_DISTANCE = 8;
