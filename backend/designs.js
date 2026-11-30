import {catalogDesign, defaultColors} from "../shared/vehicles.js";

/**
 * Finds a design by its id: "catalog:<key>" for the catalog, "custom:<id>" for designs from tenders.
 * Custom designs can only be used by the player who accepted the tender, unless `userId` is null.
 *
 * @returns {Object|null}
 */
export function findDesign(db, id, userId = null) {
    if (typeof id !== "string") return null;
    if (id.startsWith("catalog:")) return catalogDesign(id);
    if (!id.startsWith("custom:")) return null;
    const row = db.prepare("SELECT * FROM designs WHERE id = ?").get(Number(id.slice(7)));
    // drafts of the lab can't be built yet
    if (row == null || row.kind === "draft" || (userId != null && row.user_id !== userId)) return null;
    return {...JSON.parse(row.data), id, produced: row.produced};
}

/**
 * Vehicle row with its design, colors and cars, as the client and the simulation need it.
 */
export function vehicleWithDesign(db, row) {
    const design = findDesign(db, row.design);
    return {
        ...row,
        design,
        colors: row.colors == null ? defaultColors(design) : JSON.parse(row.colors),
        show_logo: row.show_logo === 1,
    };
}
