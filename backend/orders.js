import {DELIVERY_MINUTES, DELIVERY_PER_CAR, LAB_SPEED_PER_LEVEL, VEHICLES} from "../shared/balancing.js";
import {findDesign} from "./designs.js";

/**
 * When the lab of a company would have a vehicle of a design ready: it builds one after another.
 *
 * @returns {number|null} Timestamp, null when the company has no lab.
 */
export function labReadyAt(db, makerId, design, now) {
    const level = db
        .prepare(
            "SELECT MAX(o.level) FROM objects o JOIN cities c ON c.id = o.city_id WHERE c.user_id = ? AND o.type = 'tech_lab'",
        )
        .pluck()
        .get(makerId);
    if (level == null) return null;
    const busy = db.prepare("SELECT MAX(ready_at) FROM orders WHERE maker_id = ?").pluck().get(makerId) ?? 0;
    const minutes = design.buildMinutes / (1 + LAB_SPEED_PER_LEVEL * (level - 1));
    return Math.max(now, busy) + minutes * 60000;
}

/**
 * When a manufacturer delivers a vehicle.
 */
export function deliveryAt(type, cars, now) {
    const extra = Math.max(cars - (VEHICLES[type].cars?.min ?? 1), 0);
    return now + (DELIVERY_MINUTES[type] + extra * DELIVERY_PER_CAR) * 60000;
}

/**
 * Turns the orders that are ready into vehicles. The buyer pays now, the company that built it gets the
 * price minus what building cost. An order waits when the buyer doesn't have the money yet.
 */
export function deliverOrders(db, now) {
    const due = db.prepare("SELECT * FROM orders WHERE ready_at <= ? ORDER BY ready_at").all(now);
    for (const order of due) {
        db.transaction(() => {
            const buyer = db.prepare("SELECT money, user_id FROM cities WHERE id = ?").get(order.city_id);
            if (buyer.money < order.price) return;
            const line = db
                .prepare("SELECT type FROM lines WHERE id = ? AND city_id = ?")
                .get(order.line_id, order.city_id);
            db.prepare(
                "INSERT INTO vehicles (city_id, line_id, type, cost, design, colors, cars, show_logo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            ).run(
                order.city_id,
                line?.type === order.type ? order.line_id : null,
                order.type,
                order.price,
                order.design,
                order.colors,
                order.cars,
                order.show_logo,
            );
            db.prepare("UPDATE cities SET money = money - ? WHERE id = ?").run(order.price, order.city_id);
            if (order.maker_id != null && order.maker_id !== buyer.user_id) {
                db.prepare("UPDATE cities SET money = money + ? WHERE user_id = ?").run(
                    order.price - order.cost,
                    order.maker_id,
                );
            }
            db.prepare("DELETE FROM orders WHERE id = ?").run(order.id);
        })();
    }
}

/**
 * Orders of a city that are still on the way, and the vehicles its lab builds for other companies.
 */
export function cityOrders(db, cityId) {
    const userId = db.prepare("SELECT user_id FROM cities WHERE id = ?").pluck().get(cityId);
    const withDesign = (order) => ({...order, design: findDesign(db, order.design)});
    return {
        orders: db.prepare("SELECT * FROM orders WHERE city_id = ? ORDER BY ready_at").all(cityId).map(withDesign),
        production: db
            .prepare(
                "SELECT o.*, COALESCE(u.company, u.username) AS buyer FROM orders o JOIN cities c ON c.id = o.city_id JOIN users u ON u.id = c.user_id WHERE o.maker_id = ? AND o.city_id != ? ORDER BY o.ready_at",
            )
            .all(userId, cityId)
            .map(withDesign),
    };
}
