import * as THREE from "three";
import {LOGO_SIZE} from "@shared/balancing.js";
import {assembleVehicle} from "@shared/vehicles.js";
import {model} from "./models.js";

const tintedMaterials = new Map();
const logoTextures = new Map();

/**
 * Colors of the logo palette from theme.css.
 */
export function logoPalette() {
    const style = getComputedStyle(document.documentElement);
    const colors = [];
    for (let i = 0; ; i++) {
        const value = style.getPropertyValue(`--color-logo-${i}`).trim();
        if (value.length === 0) break;
        colors.push(value);
    }
    return colors;
}

/**
 * Draws a logo string (one hex digit per pixel, "." is transparent) on a canvas.
 */
export function drawLogo(canvas, logo) {
    canvas.width = LOGO_SIZE;
    canvas.height = LOGO_SIZE;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, LOGO_SIZE, LOGO_SIZE);
    const palette = logoPalette();
    for (let i = 0; i < LOGO_SIZE * LOGO_SIZE; i++) {
        const pixel = logo?.[i] ?? ".";
        if (pixel === ".") continue;
        context.fillStyle = palette[parseInt(pixel, 16)];
        context.fillRect(i % LOGO_SIZE, Math.floor(i / LOGO_SIZE), 1, 1);
    }
    return canvas;
}

function logoTexture(logo) {
    if (!logoTextures.has(logo)) {
        const texture = new THREE.CanvasTexture(drawLogo(document.createElement("canvas"), logo));
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        logoTextures.set(logo, texture);
    }
    return logoTextures.get(logo);
}

/**
 * The slot materials (slot1..slot3) have a light gray texture, the color multiplies it.
 */
export function tint(object, colors) {
    object.traverse((child) => {
        if (!child.isMesh) return;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        const tinted = materials.map((material) => {
            const slot = /^slot(\d)/.exec(material.name);
            if (slot == null) return material;
            const color = colors[Number(slot[1]) - 1];
            const key = `${material.uuid}:${color}`;
            if (!tintedMaterials.has(key)) {
                const copy = material.clone();
                copy.color = new THREE.Color(color);
                tintedMaterials.set(key, copy);
            }
            return tintedMaterials.get(key);
        });
        child.material = Array.isArray(child.material) ? tinted : tinted[0];
    });
}

function logoDecal(anchor, logo) {
    const material = new THREE.MeshLambertMaterial({map: logoTexture(logo), transparent: true, alphaTest: 0.5});
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(anchor.size, anchor.size), material);
    // vehicle coordinates: y is the length (forward = -z in three), z the height
    decal.position.set(anchor.x, anchor.z, -anchor.y);
    if (anchor.face === "up") decal.rotation.x = -Math.PI / 2;
    if (anchor.face === "right") decal.rotation.y = Math.PI / 2;
    if (anchor.face === "left") decal.rotation.y = -Math.PI / 2;
    return decal;
}

/**
 * Builds the 3D model of a vehicle from its parts.
 *
 * @param {{design: Object, cars: number, colors: string[], show_logo: boolean}} vehicle
 * @param {string|null} logo - Logo of the company, shown if the vehicle wants it.
 * @returns {THREE.Group[]} One group per unit (train cars), each centered on its origin. The length is in userData.
 */
export function buildVehicle(vehicle, logo) {
    return assembleVehicle(vehicle.design, vehicle.cars).map((unit) => {
        const group = new THREE.Group();
        for (const part of unit.parts) {
            const mesh = model(part.name);
            mesh.position.set(part.x, part.z, -part.y);
            mesh.rotation.y = part.rot;
            if (part.mirror) mesh.scale.x = -1;
            group.add(mesh);
        }
        tint(group, vehicle.colors);
        if (logo != null && vehicle.show_logo) {
            for (const anchor of unit.logos) group.add(logoDecal(anchor, logo));
        }
        group.userData.length = unit.length;
        return group;
    });
}
