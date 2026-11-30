import express from "express";
import {createRandom} from "../shared/random.js";
import {applicants, createPerson, NEW_APPLICANTS_COST, ROLES, staffNeeds} from "../shared/staff.js";
import {vehicleCapacity} from "../shared/vehicles.js";
import {cityAnswer, cityContent} from "./city.js";

// a new city starts with drivers for its first buses
const STARTING_CREW = {bus_driver: 2};
// firing someone costs this many minutes of their wage
const SEVERANCE_MINUTES = 30;

function insertPerson(db, cityId, person, placeId = null) {
    db.prepare(
        "INSERT INTO staff (city_id, role, name, look, skills, wage, place_id, hired_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
        cityId,
        person.role,
        person.name,
        JSON.stringify(person.look),
        JSON.stringify(person.skills),
        person.wage,
        placeId,
        Date.now(),
    );
}

/**
 * Staff of a city with look and skills as objects.
 */
export function cityStaff(db, cityId) {
    return db
        .prepare("SELECT * FROM staff WHERE city_id = ? ORDER BY role, id")
        .all(cityId)
        .map((row) => ({...row, look: JSON.parse(row.look), skills: JSON.parse(row.skills)}));
}

/**
 * Cities from before there was staff get people for all their vehicles and hotels once, so nothing stops
 * all of a sudden. Every city has drivers for its first buses.
 */
export function ensureStaff(db, city) {
    if (city.staff_ready === 1) return;
    db.transaction(() => {
        const content = cityContent(db, city.id);
        const random = createRandom(city.seed * 13 + 5);
        const needs = staffNeeds(content.objects, content.vehicles, (v) => vehicleCapacity(v.design, v.cars));
        const wanted = {...needs.vehicles};
        for (const [role, count] of Object.entries(STARTING_CREW)) wanted[role] = Math.max(wanted[role] ?? 0, count);
        for (const [role, count] of Object.entries(wanted)) {
            for (let i = 0; i < count; i++) insertPerson(db, city.id, createPerson(random, role));
        }
        for (const [hotel, need] of needs.hotels) {
            for (const [role, count] of Object.entries(need)) {
                for (let i = 0; i < count; i++) insertPerson(db, city.id, createPerson(random, role), hotel.id);
            }
        }
        db.prepare("UPDATE cities SET staff_ready = 1 WHERE id = ?").run(city.id);
    })();
}

/**
 * Routes for the staff: the people working, the job board, hiring and firing.
 */
export function staffRoutes({db, prepareCity}) {
    const router = express.Router();

    const board = (city) => applicants(city.seed, city.board_seed, JSON.parse(city.board_taken));
    const state = (city) => ({staff: cityStaff(db, city.id), applicants: board(city), boardCost: NEW_APPLICANTS_COST});
    const answer = (response, city, status = 200) => {
        const fresh = db.prepare("SELECT * FROM cities WHERE id = ?").get(city.id);
        response.status(status).json({...cityAnswer(db, city.id), staffState: state(fresh)});
    };

    router.get("/staff", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        response.json(state(city));
    });

    router.post("/staff/hire", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const {key, place} = request.body ?? {};
        const person = board(city).find((a) => a.key === key);
        if (person == null) {
            response.status(404).json({error: "not_found"});
            return;
        }
        let placeId = null;
        if (ROLES[person.role].hotel) {
            const hotel = db.prepare("SELECT id FROM objects WHERE id = ? AND city_id = ?").get(Number(place), city.id);
            if (hotel == null) {
                response.status(400).json({error: "invalid_request"});
                return;
            }
            placeId = hotel.id;
        }
        insertPerson(db, city.id, person, placeId);
        const taken = [...JSON.parse(city.board_taken), key];
        db.prepare("UPDATE cities SET board_taken = ? WHERE id = ?").run(JSON.stringify(taken), city.id);
        answer(response, city, 201);
    });

    router.delete("/staff/:id", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        const person = db
            .prepare("SELECT * FROM staff WHERE id = ? AND city_id = ?")
            .get(Number(request.params.id), city.id);
        if (person == null) {
            response.status(404).json({error: "not_found"});
            return;
        }
        db.prepare("DELETE FROM staff WHERE id = ?").run(person.id);
        db.prepare("UPDATE cities SET money = MAX(money - ?, 0) WHERE id = ?").run(
            person.wage * SEVERANCE_MINUTES,
            city.id,
        );
        answer(response, city);
    });

    // new people on the job board, for a fee
    router.post("/staff/applicants", (request, response) => {
        const city = prepareCity(request, response);
        if (city == null) return;
        if (city.money < NEW_APPLICANTS_COST) {
            response.status(402).json({error: "not_enough_money"});
            return;
        }
        db.prepare(
            "UPDATE cities SET money = money - ?, board_seed = board_seed + 1, board_taken = '[]' WHERE id = ?",
        ).run(NEW_APPLICANTS_COST, city.id);
        answer(response, city);
    });

    return router;
}
