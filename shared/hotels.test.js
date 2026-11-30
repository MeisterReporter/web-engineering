import {describe, expect, it} from "vitest";
import {HOTELS} from "./balancing.js";
import {checkPrices, hotelRates, hotelRating, hotelReviews, hotelRooms} from "./hotels.js";

const make = (type, level = 1, prices = null) => ({id: 3, type, level, settings: prices && {prices}});

describe("hotels", () => {
    it("has other rooms in every kind of hotel, a higher level has more and finer ones", () => {
        expect(hotelRooms(make("hotel_budget")).map((r) => r.type)).toContain("dorm");
        expect(hotelRooms(make("hotel_luxury")).map((r) => r.type)).toContain("suite");
        const one = hotelRooms(make("hotel", 1));
        const three = hotelRooms(make("hotel", 3));
        expect(three[0].count).toBeGreaterThan(one[0].count);
        expect(three[0].fair).toBeGreaterThan(one[0].fair);
    });

    it("rates the value of the prices, cheap rooms fill the hotel", () => {
        const fair = hotelRating(make("hotel"));
        const cheap = make("hotel", 1, {single: 40, double: 50, family: 70});
        const expensive = make("hotel", 1, {single: 200, double: 300, family: 400});
        expect(hotelRating(cheap).value).toBeGreaterThan(fair.value);
        expect(hotelRating(expensive).stars).toBeLessThan(fair.stars);
        expect(hotelRates(cheap).occupancy).toBeGreaterThan(hotelRates(expensive).occupancy);
        // friendly and clean staff brings more guests
        const good = {friendliness: 1, cleanliness: 1};
        expect(hotelRates(make("hotel"), good).income).toBeGreaterThan(hotelRates(make("hotel")).income);
    });

    it("writes reviews that fit and checks the prices", () => {
        const rating = hotelRating(make("hotel"), {friendliness: 1, cleanliness: 1});
        const reviews = hotelReviews(make("hotel"), rating, 5);
        expect(reviews).toHaveLength(3);
        expect(hotelReviews(make("hotel"), rating, 5)).toEqual(reviews);
        expect(checkPrices("hotel", {single: 80})).toBe(true);
        expect(checkPrices("hotel", {suite: 80})).toBe(false);
        expect(checkPrices("hotel", {single: 0})).toBe(false);
        expect(Object.keys(HOTELS)).toHaveLength(3);
    });
});
