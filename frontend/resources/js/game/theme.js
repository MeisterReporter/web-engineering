import * as THREE from "three";

/**
 * Reads a color variable from theme.css, so the 3D scene uses the same palette as the UI.
 *
 * @param {string} name - Variable name including the leading "--".
 * @returns {THREE.Color}
 */
export function themeColor(name) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (value.length === 0) {
        console.warn("themeColor: unknown variable " + name);
        return new THREE.Color(1, 0, 1);
    }
    return new THREE.Color(value);
}
