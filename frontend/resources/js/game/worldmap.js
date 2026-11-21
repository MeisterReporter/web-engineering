import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {CELL_METERS, GRID_SIZE} from "@shared/balancing.js";

/**
 * Shows the world map and lets the player click the center of the new city.
 * The returned promise resolves after the player confirmed a location.
 *
 * @param {HTMLElement} container - Overlay that contains `#world-map` and `#world-map-confirm`.
 * @returns {Promise<{lat: number, lon: number}>}
 */
export function pickLocation(container) {
    container.classList.remove("hidden");
    const mapElement = container.querySelector("#world-map");
    const confirm = container.querySelector("#world-map-confirm");
    const cancel = container.querySelector("#world-map-cancel");
    confirm.disabled = true;

    const map = L.map(mapElement, {worldCopyJump: true}).setView([51.1, 10.4], 6);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 17,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    let selection = null;
    let marker = null;
    map.on("click", (e) => {
        const {lat, lng} = e.latlng.wrap();
        selection = {lat, lon: lng};
        if (marker == null) {
            const color = getComputedStyle(document.documentElement).getPropertyValue("--color-bus");
            marker = L.rectangle(fieldBounds(selection), {color, weight: 3}).addTo(map);
        } else {
            marker.setBounds(fieldBounds(selection));
        }
        confirm.disabled = false;
    });

    return new Promise((resolve, reject) => {
        const close = () => {
            map.remove();
            container.classList.add("hidden");
        };
        confirm.onclick = () => {
            if (selection == null) return;
            close();
            resolve(selection);
        };
        cancel.onclick = () => {
            close();
            reject(new Error("cancelled"));
        };
    });
}

function fieldBounds({lat, lon}) {
    const half = (GRID_SIZE * CELL_METERS) / 2;
    const dLat = half / 111320;
    const dLon = half / (111320 * Math.cos((lat * Math.PI) / 180));
    return [
        [lat - dLat, lon - dLon],
        [lat + dLat, lon + dLon],
    ];
}
