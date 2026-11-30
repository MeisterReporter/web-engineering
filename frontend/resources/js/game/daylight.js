import * as THREE from "three";
import {GAME_MINUTES_PER_SECOND} from "@shared/balancing.js";

const DAY = 24 * 60;
const SUNRISE = 6;
const SUNSET = 20;
const NOON = new THREE.Color(1, 1, 1);
const EVENING = new THREE.Color(1, 0.7, 0.48);
const NIGHT = new THREE.Color(0.25, 0.3, 0.55);

function smoothstep(a, b, x) {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
}

/**
 * Minute of the day with the seconds, so the light moves smoothly.
 */
export function dayMinute(now) {
    return ((now / 1000) * GAME_MINUTES_PER_SECOND) % DAY;
}

/**
 * Light at a time of the game day: the sun rises in the east at 6 and sets in the west at 20,
 * low sun gives warm light, the night is dark blue.
 *
 * @param {number} minute - 0..1440
 * @returns {{light: number, elevation: number, azimuth: number, color: THREE.Color}} light: 0 (night) .. 1
 *          (day), azimuth: 0 in the east .. PI in the west.
 */
export function daylight(minute) {
    const day = (minute / 60 - SUNRISE) / (SUNSET - SUNRISE);
    const elevation = Math.sin(Math.PI * day);
    // the night is short enough that the sine stays below 0 until the sunrise
    const light = smoothstep(-0.1, 0.3, elevation);
    const sunColor = EVENING.clone().lerp(NOON, smoothstep(0.05, 0.5, elevation));
    return {
        light,
        elevation,
        azimuth: Math.PI * Math.min(Math.max(day, 0), 1),
        color: NIGHT.clone().lerp(sunColor, light),
    };
}
