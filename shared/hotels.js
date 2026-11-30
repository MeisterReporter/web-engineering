import {HOTEL, HOTELS} from "./balancing.js";
import {createRandom, pick} from "./random.js";

const REVIEWS = 3;

/**
 * Whether a building is a hotel with rooms.
 */
export function isHotel(type) {
    return HOTELS[type] != null;
}

/**
 * The rooms of a hotel at its level with the price a night that is normal for them and the one that is set.
 *
 * @param {Object} object - With type, level and optional settings.prices.
 * @returns {{type: string, count: number, fair: number, price: number}[]}
 */
export function hotelRooms(object) {
    const luxury = 1 + HOTEL.luxuryPerLevel * ((object.level ?? 1) - 1);
    return Object.entries(HOTELS[object.type].rooms).map(([type, room]) => {
        const fair = Math.round(room.fair * luxury);
        return {type, count: room.count[(object.level ?? 1) - 1], fair, price: object.settings?.prices?.[type] ?? fair};
    });
}

/**
 * What the guests think: friendliness and cleanliness come from the staff, the value from the prices.
 *
 * @param {Object} object
 * @param {{friendliness?: number, cleanliness?: number}} [service] - 0..1, from the staff.
 * @returns {{friendliness: number, cleanliness: number, value: number, stars: number}} 0..1, stars 1..5.
 */
export function hotelRating(object, service = {}) {
    const rooms = hotelRooms(object);
    const value =
        rooms.reduce((sum, room) => sum + Math.min(Math.max(0.5 + (room.fair - room.price) / room.fair, 0), 1), 0) /
        rooms.length;
    const friendliness = service.friendliness ?? HOTEL.service;
    const cleanliness = service.cleanliness ?? HOTEL.service;
    const {weights} = HOTEL;
    const score = weights.friendliness * friendliness + weights.cleanliness * cleanliness + weights.value * value;
    return {friendliness, cleanliness, value, stars: 1 + 4 * score};
}

/**
 * Taken rooms and money of a hotel: better stars and lower prices fill it.
 *
 * @returns {{rooms: Object[], occupancy: number, income: number}} rooms with `taken` (share 0..1), income per minute.
 */
export function hotelRates(object, service = {}) {
    const {stars} = hotelRating(object, service);
    const liked = (stars / 3) ** 0.7;
    let income = 0;
    let taken = 0;
    let total = 0;
    const rooms = hotelRooms(object).map((room) => {
        const share = Math.min(
            HOTEL.occupancy * liked * (room.fair / room.price) ** HOTEL.priceElasticity,
            HOTEL.maxOccupancy,
        );
        income += room.count * share * room.price * HOTEL.income;
        taken += room.count * share;
        total += room.count;
        return {...room, taken: share};
    });
    return {rooms, occupancy: total === 0 ? 0 : taken / total, income};
}

/**
 * A few reviews of guests that fit the rating, the same ones for a day.
 *
 * @param {Object} object
 * @param {Object} rating - From hotelRating.
 * @param {number} day - Number of the game day, a new day brings new reviews.
 * @returns {{stars: number, topic: string, good: boolean, guest: number}[]} topic and good pick the text,
 *          guest the name.
 */
export function hotelReviews(object, rating, day) {
    const random = createRandom(object.id * 7919 + day);
    const topics = ["friendliness", "cleanliness", "value"];
    const reviews = [];
    for (let i = 0; i < REVIEWS; i++) {
        const topic = pick(random, topics);
        const score = rating[topic] + (random() - 0.5) * 0.3;
        const stars = Math.min(Math.max(Math.round(rating.stars + (random() - 0.5) * 1.5), 1), 5);
        reviews.push({stars, topic, good: score >= 0.5, guest: Math.floor(random() * 1000)});
    }
    return reviews;
}

/**
 * Checks the prices a player sets for the rooms of a hotel.
 */
export function checkPrices(type, prices) {
    if (prices == null || typeof prices !== "object" || Array.isArray(prices)) return false;
    return Object.entries(prices).every(
        ([room, price]) =>
            HOTELS[type].rooms[room] != null &&
            Number.isInteger(price) &&
            price >= HOTEL.minPrice &&
            price <= HOTEL.maxPrice,
    );
}
