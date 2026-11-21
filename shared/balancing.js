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
