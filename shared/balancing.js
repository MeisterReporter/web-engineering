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
/** Max. slope (height difference / cell size) of a cell that can carry a building. */
export const MAX_SLOPE_BUILDING = 0.25;
export const MAX_SLOPE_ROAD = 0.3;
/** Trains can't climb much, so rails have the strictest limit. */
export const MAX_SLOPE_RAIL = 0.12;

// Economy

export const START_MONEY = 20000;

// Buildings
// size: [width, depth] in cells. cost: building price, upkeep and income: per minute.
// capacity: passengers that can be there at the same time without damage.
// fun: 0..1, dampens the health loss. health: max. health at level 1.
// supply: power plants supply every building within this radius (in cells).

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
    residential: {
        category: "city",
        size: [1, 1],
        cost: 300,
        upkeep: 0.5,
        income: 3,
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
        income: 4,
        capacity: 25,
        fun: 0.15,
        health: 40,
        maxLevel: 3,
        needsPower: true,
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
};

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
