import {VEHICLES} from "./balancing.js";
import {hotelRooms, isHotel} from "./hotels.js";
import {securityNeed, wageFactor} from "./policy.js";
import {createRandom, pick} from "./random.js";

/**
 * Jobs, what they are good at and what a normal person of the job earns per minute. vehicle: the type
 * of vehicle the job is needed for, per vehicle (count) or per seats of it (perSeats), drives: without
 * them the vehicle can't go. hotel: needed per hotel level (perLevel) or per rooms (perRooms).
 */
export const ROLES = {
    bus_driver: {skills: ["punctuality", "safety", "friendliness"], wage: 0.25, vehicle: "bus", count: 1, drives: true},
    train_driver: {
        skills: ["punctuality", "safety", "friendliness"],
        wage: 0.35,
        vehicle: "train",
        count: 1,
        drives: true,
    },
    conductor: {skills: ["thoroughness", "friendliness", "calm"], wage: 0.22, vehicle: "train", count: 1},
    pilot: {skills: ["punctuality", "safety", "friendliness"], wage: 0.6, vehicle: "plane", count: 2, drives: true},
    cabin: {skills: ["friendliness", "calm", "thoroughness"], wage: 0.28, vehicle: "plane", perSeats: 50},
    reception: {skills: ["friendliness", "languages", "calm"], wage: 0.22, hotel: true, perLevel: 1},
    cleaning: {skills: ["thoroughness", "speed", "friendliness"], wage: 0.16, hotel: true, perRooms: 12},
    // as many as the security level of the company policy asks for
    security: {skills: ["calm", "thoroughness", "friendliness"], wage: 0.24, policy: true},
};

export const APPLICANTS_PER_ROLE = 4;
/** Money for a new set of applicants on the job board. */
export const NEW_APPLICANTS_COST = 400;
/** A wage this much below the normal one makes people unhappy, above it happy. */
const SKILL_WAGE = 0.6;

const FIRST_NAMES = [
    "Anna",
    "Ben",
    "Clara",
    "Deniz",
    "Elif",
    "Finn",
    "Greta",
    "Hamid",
    "Ida",
    "Jonas",
    "Kaya",
    "Lars",
    "Mia",
    "Nils",
    "Olga",
    "Paul",
    "Quinn",
    "Rosa",
    "Sami",
    "Tilda",
    "Udo",
    "Vera",
    "Wim",
    "Xenia",
    "Yusuf",
    "Zoe",
    "Aylin",
    "Bruno",
    "Chiara",
    "Dragan",
    "Emma",
    "Farid",
    "Hanne",
    "Igor",
    "Jana",
    "Kemal",
    "Lotte",
    "Malik",
    "Nora",
    "Oskar",
];
const LAST_NAMES = [
    "Adler",
    "Becker",
    "Çelik",
    "Dietrich",
    "Engel",
    "Fischer",
    "Günther",
    "Hoffmann",
    "Ilić",
    "Jansen",
    "Kowalski",
    "Lindqvist",
    "Meyer",
    "Nowak",
    "Okafor",
    "Petrov",
    "Quast",
    "Rossi",
    "Schulz",
    "Tanaka",
    "Ulrich",
    "Vogel",
    "Weber",
    "Yilmaz",
    "Zimmer",
    "Brandt",
    "Haas",
    "Krüger",
    "Lorenz",
    "Wolf",
];
// parts of the look, the portrait combines them, see frontend game/portrait.js
export const LOOKS = {
    skin: 6,
    hair: 9,
    hairColor: 8,
    eyes: 4,
    brows: 3,
    mouth: 4,
    beard: 4,
    glasses: 3,
    top: 5,
    topColor: 8,
    hat: 5,
};

/**
 * A random person for a job: name, look, skills and the wage they want. Better people want more.
 *
 * @param {() => number} random
 * @param {string} role
 */
export function createPerson(random, role) {
    const look = Object.fromEntries(Object.entries(LOOKS).map(([key, count]) => [key, Math.floor(random() * count)]));
    const skills = Object.fromEntries(
        ROLES[role].skills.map((skill) => [skill, Math.round((0.2 + random() * 0.8) * 100) / 100]),
    );
    const average = Object.values(skills).reduce((a, b) => a + b, 0) / ROLES[role].skills.length;
    const wage = ROLES[role].wage * (1 + (average - 0.6) * SKILL_WAGE * 2) * (0.85 + random() * 0.3);
    return {
        role,
        name: `${pick(random, FIRST_NAMES)} ${pick(random, LAST_NAMES)}`,
        look,
        skills,
        wage: Math.round(wage * 100) / 100,
    };
}

/**
 * The job board of a city: the same applicants until it is renewed (seed) or they are hired (taken).
 *
 * @param {number} citySeed
 * @param {number} boardSeed
 * @param {string[]} taken - Keys of the applicants that were hired, "<role>:<index>".
 * @returns {Object[]} applicants with their `key`.
 */
export function applicants(citySeed, boardSeed, taken = []) {
    const list = [];
    for (const role of Object.keys(ROLES)) {
        const random = createRandom(citySeed * 31 + boardSeed * 7919 + role.length * 104729 + role.charCodeAt(0));
        for (let i = 0; i < APPLICANTS_PER_ROLE; i++) {
            const person = createPerson(random, role);
            const key = `${role}:${i}`;
            if (!taken.includes(key)) list.push({...person, key});
        }
    }
    return list;
}

/**
 * How many people of each job the vehicles on the lines and the hotels need.
 *
 * @returns {{vehicles: Object<string, number>, hotels: Map<Object, Object<string, number>>}}
 */
export function staffNeeds(objects, vehicles, capacityOf) {
    const forVehicles = {};
    for (const vehicle of vehicles) {
        if (vehicle.line_id == null) continue;
        for (const [role, entry] of Object.entries(ROLES)) {
            if (entry.vehicle !== vehicle.design.type) continue;
            const count = entry.perSeats != null ? Math.ceil(capacityOf(vehicle) / entry.perSeats) : entry.count;
            forVehicles[role] = (forVehicles[role] ?? 0) + count;
        }
    }
    const hotels = new Map();
    for (const object of objects) {
        if (!isHotel(object.type)) continue;
        const rooms = hotelRooms(object).reduce((sum, room) => sum + room.count, 0);
        hotels.set(object, {
            reception: ROLES.reception.perLevel * object.level,
            cleaning: Math.ceil(rooms / ROLES.cleaning.perRooms),
        });
    }
    return {vehicles: forVehicles, hotels};
}

const average = (people, skill, fallback = 0.5) =>
    people.length === 0 ? fallback : people.reduce((sum, p) => sum + (p.skills[skill] ?? 0.5), 0) / people.length;

/**
 * Who works where and what follows from it: vehicles without their crew stand, the skills of the crews
 * change the lines, the staff of a hotel its friendliness and cleanliness.
 *
 * @param {Object[]} staff - Hired people with role, skills and place_id (hotel staff).
 * @param {Object[]} objects
 * @param {Object[]} vehicles - With line_id and design.
 * @param {(vehicle: Object) => number} capacityOf
 * @param {{policy?: Object, lines?: number}} [company] - The policy asks for security people per line.
 * @returns {{standing: Set<Object>, crews: Object<string, Object>, service: Object<number, Object>,
 *            wages: number, needs: Object, have: Object<string, number>, securityShare: number}}
 *          crews: per vehicle type the average skills of the people driving, service: per hotel id.
 */
export function staffing(staff, objects, vehicles, capacityOf, {policy = null, lines = 0} = {}) {
    const needs = staffNeeds(objects, vehicles, capacityOf);
    if (policy != null) needs.vehicles.security = securityNeed(policy, lines);
    const free = {};
    for (const person of staff) {
        if (ROLES[person.role].hotel || ROLES[person.role].policy) continue;
        (free[person.role] ??= []).push(person);
    }
    const have = Object.fromEntries(
        Object.keys(ROLES).map((role) => [role, staff.filter((p) => p.role === role).length]),
    );
    // vehicles get their crew one after another, the last ones stand when people are missing
    const standing = new Set();
    const used = {};
    for (const vehicle of vehicles) {
        if (vehicle.line_id == null) continue;
        const roles = Object.entries(ROLES).filter(([, entry]) => entry.vehicle === vehicle.design.type);
        const wanted = roles.map(([role, entry]) => [
            role,
            entry.perSeats != null ? Math.ceil(capacityOf(vehicle) / entry.perSeats) : entry.count,
        ]);
        // only the people who drive are a must, conductors and cabin crew only make it better
        const drives = wanted.filter(([role]) => ROLES[role].drives);
        if (drives.some(([role, count]) => (used[role] ?? 0) + count > (free[role]?.length ?? 0))) {
            standing.add(vehicle);
            continue;
        }
        for (const [role, count] of wanted) used[role] = (used[role] ?? 0) + count;
    }
    const crews = {};
    for (const type of Object.keys(VEHICLES)) {
        const drivers = Object.entries(ROLES)
            .filter(([, entry]) => entry.vehicle === type && entry.drives)
            .flatMap(([role]) => free[role] ?? []);
        const helpers = Object.entries(ROLES)
            .filter(([, entry]) => entry.vehicle === type && !entry.drives)
            .flatMap(([role]) => free[role] ?? []);
        const neededHelpers = Object.entries(needs.vehicles)
            .filter(([role]) => ROLES[role].vehicle === type && !ROLES[role].drives)
            .reduce((sum, [, count]) => sum + count, 0);
        crews[type] = {
            punctuality: average(drivers, "punctuality"),
            safety: average(drivers, "safety"),
            friendliness: average([...drivers, ...helpers], "friendliness"),
            // share of the vehicles with a conductor or cabin crew, they check the tickets
            checked:
                neededHelpers === 0
                    ? 0
                    : Math.min(helpers.length / neededHelpers, 1) * average(helpers, "thoroughness"),
        };
    }
    const service = {};
    for (const [hotel, need] of needs.hotels) {
        const here = staff.filter((p) => p.place_id === hotel.id);
        const reception = here.filter((p) => p.role === "reception");
        const cleaning = here.filter((p) => p.role === "cleaning");
        // too few people can't do it as well, however good they are
        const share = (people, count) => Math.min(people.length / Math.max(count, 1), 1);
        service[hotel.id] = {
            friendliness: average(reception, "friendliness", 0.2) * (0.4 + 0.6 * share(reception, need.reception)),
            cleanliness: average(cleaning, "thoroughness", 0.2) * (0.4 + 0.6 * share(cleaning, need.cleaning)),
        };
    }
    const wages = staff.reduce((sum, p) => sum + p.wage, 0) * (policy == null ? 1 : wageFactor(policy));
    const securityNeeded = needs.vehicles.security ?? 0;
    const securityShare = securityNeeded === 0 ? 1 : Math.min(have.security / securityNeeded, 1);
    return {standing, crews, service, wages, needs, have, securityShare};
}
