import {catalogDesign, defaultColors} from "../shared/vehicles.js";

/**
 * Finds a design by its id: "catalog:<key>" for the catalog, "custom:<id>" for designs from tenders and the
 * lab. Custom designs can only be used by their company, unless `userId` is null or the design is offered on
 * the market.
 *
 * @returns {Object|null}
 */
export function findDesign(db, id, userId = null) {
    if (typeof id !== "string") return null;
    if (id.startsWith("catalog:")) return catalogDesign(id);
    if (!id.startsWith("custom:")) return null;
    const row = db.prepare("SELECT * FROM designs WHERE id = ?").get(Number(id.slice(7)));
    // drafts of the lab can't be built yet
    if (row == null || row.kind === "draft") return null;
    if (userId != null && row.user_id !== userId && row.market_price == null) return null;
    return {
        ...JSON.parse(row.data),
        id,
        produced: row.produced,
        maker: row.kind === "lab" ? row.user_id : null,
        marketPrice: row.market_price,
    };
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
