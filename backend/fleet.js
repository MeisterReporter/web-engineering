import express from "express";
import crypto from "crypto";
import {TENDER_FEE, TENDER_LIMITS, TENDER_SECONDS, VEHICLES} from "../shared/balancing.js";
import {gameYear} from "../shared/era.js";
import {catalogDesigns, checkWishes, generateOffers} from "../shared/vehicles.js";
import {settleMoney} from "./city.js";

function tenderAnswer(row) {
    const tender = {...row, wishes: JSON.parse(row.wishes)};
    const ready = Date.now() >= row.ready_at;
    return {
        id: row.id,
        type: row.type,
        wishes: tender.wishes,
        created_at: row.created_at,
        ready_at: row.ready_at,
        accepted: row.accepted,
        offers: ready ? generateOffers(tender) : null,
    };
}

/**
 * Vehicle market: the catalog, own designs from tenders and the tenders themselves.
 */
export function fleetRoutes({db}) {
    const router = express.Router();

    router.get("/designs", (request, response) => {
        const own = db
            .prepare("SELECT * FROM designs WHERE user_id = ? AND kind != 'draft' ORDER BY id")
            .all(request.user.id)
            .map((row) => ({...JSON.parse(row.data), id: `custom:${row.id}`, produced: row.produced}));
        const offers = db
            .prepare(
                "SELECT d.*, COALESCE(u.company, u.username) AS maker_name FROM designs d JOIN users u ON u.id = d.user_id WHERE d.market_price IS NOT NULL AND d.user_id != ? ORDER BY d.id",
            )
            .all(request.user.id)
            .map((row) => ({
                ...JSON.parse(row.data),
                id: `custom:${row.id}`,
                produced: row.produced,
                marketPrice: row.market_price,
                makerName: row.maker_name,
            }));
        response.json([...catalogDesigns(), ...own, ...offers]);
    });

    router.get("/tenders", (request, response) => {
        const rows = db.prepare("SELECT * FROM tenders WHERE user_id = ? ORDER BY id DESC").all(request.user.id);
        response.json(rows.map(tenderAnswer));
    });

    router.post("/tenders", (request, response) => {
        const {type, wishes} = request.body ?? {};
        if (TENDER_LIMITS[type] == null) {
            response.status(400).json({error: "invalid_request"});
            return;
        }
        const city = db.prepare("SELECT id, created_at FROM cities WHERE user_id = ?").get(request.user.id);
        if (city == null) {
            response.status(404).json({error: "no_city"});
            return;
        }
        const year = gameYear(city.created_at, Date.now());
        const error = checkWishes(type, wishes, year);
        if (error != null) {
            response.status(error === "drive_unavailable" ? 409 : 400).json({error});
            return;
        }
        if (settleMoney(db, city.id) < TENDER_FEE) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        const clean = {
            drive: wishes.drive ?? VEHICLES[type].defaultDrive,
            year,
            layout: wishes.layout,
            maxSpeed: Number(wishes.maxSpeed),
            consumption: Number(wishes.consumption),
            price: Number(wishes.price),
        };
        const now = Date.now();
        const info = db
            .prepare(
                "INSERT INTO tenders (user_id, type, wishes, seed, created_at, ready_at) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .run(
                request.user.id,
                type,
                JSON.stringify(clean),
                crypto.randomInt(0, 2 ** 31),
                now,
                now + TENDER_SECONDS * 1000,
            );
        db.prepare("UPDATE cities SET money = money - ? WHERE id = ?").run(TENDER_FEE, city.id);
        const row = db.prepare("SELECT * FROM tenders WHERE id = ?").get(info.lastInsertRowid);
        response.status(201).json(tenderAnswer(row));
    });

    // the offer becomes a design of the player, the vehicles are bought on the market as usual
    router.post("/tenders/:id/accept", (request, response) => {
        const row = db
            .prepare("SELECT * FROM tenders WHERE id = ? AND user_id = ?")
            .get(Number(request.params.id), request.user.id);
        if (row == null) {
            response.status(404).json({error: "not_found"});
            return;
        }
        if (Date.now() < row.ready_at) {
            response.status(409).json({error: "tender_running"});
            return;
        }
        if (row.accepted != null) {
            response.status(409).json({error: "tender_closed"});
            return;
        }
        const offers = generateOffers({...row, wishes: JSON.parse(row.wishes)});
        const index = Number(request.body?.offer);
        if (!Number.isInteger(index) || offers[index] == null) {
            response.status(400).json({error: "invalid_request"});
            return;
        }
        const info = db
            .prepare("INSERT INTO designs (user_id, data, created_at) VALUES (?, ?, ?)")
            .run(request.user.id, JSON.stringify(offers[index]), Date.now());
        db.prepare("UPDATE tenders SET accepted = ? WHERE id = ?").run(index, row.id);
        response.status(201).json({...offers[index], id: `custom:${info.lastInsertRowid}`});
    });

    return router;
}
