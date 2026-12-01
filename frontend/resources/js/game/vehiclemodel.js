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

// trains have a seat this often along the car, planes along the cabin
const TRAIN_SEAT_EVERY = 0.13;
const PLANE_SEAT_EVERY = 0.09;
// a plane is this much longer than its cabin (see planeParts in shared/vehicles.js)
const PLANE_NOSE_AND_TAIL = 0.6;
// the parts that make the body: the people in the windows sit just outside of it, not on the wings
const BODY_ROLES = ["segment", "car", "cab", "fuselage"];

/**
 * The seats along a vehicle unit where people can be seen in the windows: for buses the window segments,
 * for trains along the car. Both sides, side 1 is right. z along the unit like the model (forward is -z).
 *
 * @returns {{side: number, z: number}[]}
 */
function seatsOf(type, unit) {
    const places = [];
    if (type === "bus") {
        for (const part of unit.parts) {
            if (part.name.endsWith("_seg_window")) places.push(-(part.y + 0.04));
        }
    } else if (type === "train" && unit.parts.some((part) => /^train_(car|cab)/.test(part.name))) {
        const count = Math.floor((unit.length * 0.7) / TRAIN_SEAT_EVERY);
        for (let i = 0; i < count; i++) places.push((i - (count - 1) / 2) * TRAIN_SEAT_EVERY);
    } else if (type === "plane") {
        // along the cabin, not in the cockpit and the tail
        const fuselage = unit.parts.find((part) => part.role === "fuselage");
        const cabin = unit.length - PLANE_NOSE_AND_TAIL;
        for (let y = fuselage.y + PLANE_SEAT_EVERY; y < fuselage.y + cabin - PLANE_SEAT_EVERY; y += PLANE_SEAT_EVERY) {
            places.push(-y);
        }
    }
    return places.flatMap((z) => [
        {side: 1, z},
        {side: -1, z},
    ]);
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
        group.userData.seats = seatsOf(vehicle.design.type, unit);
        // half the width of the body, the people in the windows sit just outside of it
        const body = new THREE.Box3();
        group.children.forEach((child, index) => {
            if (BODY_ROLES.includes(unit.parts[index]?.role)) body.expandByObject(child);
        });
        group.userData.side = body.isEmpty() ? new THREE.Box3().setFromObject(group).max.x : body.max.x;
        return group;
    });
}
