import * as THREE from "three";
import {BUILDINGS} from "@shared/balancing.js";
import {footprint, objectSize, Occupancy} from "@shared/grid.js";
import {accessibleBuildings, needsAccess} from "@shared/access.js";
import {isGridPart, PowerGrid} from "@shared/powergrid.js";
import {curveGeometry, isCurve} from "@shared/tracks.js";
import {receiveGroundLight} from "./groundlight.js";
import {themeColor} from "./theme.js";

const NEIGHBOURS = [
    {x: 0, y: -1},
    {x: 1, y: 0},
    {x: 0, y: 1},
    {x: -1, y: 0},
];

// the rotor sits in front of the nacelle, height per level (see the models)
const ROTOR = {1: 1.65, 2: 2.25};
const ROTOR_SPEED = 1.5;
const YAW_SPEED = 0.5;
// frame around the stations that can be picked for a line
const FRAME = {thickness: 0.1, height: 0.08, gap: 0.08};
const PULSE_SPEED = 4;
// the preview of a building before it is built
const GHOST_OPACITY = 0.6;
const GHOST_RED = new THREE.Color(1, 0.25, 0.2);
// buildings that are moved away or demolished: how red and how much they shine through
const MARK_RED = 0.85;
const MARK_OPACITY = 0.6;
// the signs that float above buildings without power or without a way to them
const SIGN_SIZE = 0.7;
const SIGN_LIFT = 0.45;
const SIGN_BOB = 0.08;
// the map views color the buildings: fine, a problem, part of the power grid, nothing to do with it
const VIEW_COLORS = {ok: "--color-win", bad: "--color-lose", grid: "--color-bus", dim: "--color-mute"};
// in the power view the cables are drawn wider, above roads and rails
const VIEW_CABLE_WIDTH = 0.16;
// where the wires hang on the cross arms of a mast (x across, height), see power_line in the models
const MAST_ARMS = [
    [-0.32, 0.99],
    [0.32, 0.99],
    [-0.24, 1.19],
    [0.24, 1.19],
];
// how far a wire hangs down in the middle, per cell of length
const WIRE_SAG = 0.1;
const CABLE_WIDTH = 0.08;
// wires and cables also connect over the corners
const AROUND = [
    {x: 1, y: 0},
    {x: 1, y: 1},
    {x: 0, y: 1},
    {x: -1, y: 1},
    {x: -1, y: 0},
    {x: -1, y: -1},
    {x: 0, y: -1},
    {x: 1, y: -1},
];

/**
 * Model of a building at a level, every level has its own model. Some buildings have several looks.
 */
function modelName(type, level = 1, variant = 1) {
    const base = variant > 1 ? `${type}_v${variant}` : type;
    return level > 1 ? `${base}_${level}` : base;
}

/**
 * The look of a building, always the same for the same place.
 */
function variantOf(object) {
    const variants = BUILDINGS[object.type].variants ?? 1;
    return 1 + (Math.abs((object.x * 73856093) ^ (object.y * 19349663)) % variants);
}

export const MODEL_NAMES = [
    "road_node",
    "road_arm",
    "rail_node",
    "rail_arm",
    "footpath_node",
    "footpath_arm",
    "footpath_curve_1",
    "bridge",
];
for (const [type, building] of Object.entries(BUILDINGS)) {
    if (building.track != null) continue;
    for (let level = 1; level <= building.maxLevel; level++) {
        for (let variant = 1; variant <= (building.variants ?? 1); variant++) {
            MODEL_NAMES.push(modelName(type, level, variant));
        }
    }
}
for (const level of Object.keys(ROTOR)) MODEL_NAMES.push(modelName("wind_turbine_rotor", Number(level)));
for (const track of ["road", "rail"]) {
    for (const size of [1, 2, 3]) MODEL_NAMES.push(`${track}_curve_${size}`);
}

/**
 * Track type ("road" or "rail") an object connects to, or null.
 */
function trackOf(type) {
    return BUILDINGS[type].track ?? BUILDINGS[type].connects ?? null;
}

const vertex = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Bends all meshes of `object` so they follow the terrain surface. The height of a vertex above
 * the model origin is kept. Every mesh gets its own geometry for that.
 */
function conformToTerrain(object, terrain) {
    object.updateMatrixWorld(true);
    object.traverse((child) => {
        if (!child.isMesh) return;
        const geometry = child.geometry.clone();
        const position = geometry.attributes.position;
        const inverse = child.matrixWorld.clone().invert();
        for (let i = 0; i < position.count; i++) {
            vertex.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
            // small offset against z-fighting with the terrain
            vertex.y += terrain.heightAt(vertex.x, vertex.z) - object.position.y + 0.01;
            vertex.applyMatrix4(inverse);
            position.setXYZ(i, vertex.x, vertex.y, vertex.z);
        }
        geometry.computeVertexNormals();
        child.geometry = geometry;
    });
}

// The lowest part of a building lies on the ground: its plate and the foot of its walls follow the terrain,
// everything above stands straight. The plates are cut into pieces of at most this size first, so they
// follow the terrain between the corners of the cells too.
const BASE_LAYER = 0.1;
const BASE_PIECE = 0.3;
// ground that varies less than this under a building counts as flat, the model stays as it is
const FLAT = 0.02;
// open places without walls: everything on them follows the ground, the trees and benches too
const OPEN_PLACES = ["park_small", "park", "park_large", "solar_park"];
const subdivided = new WeakMap();

/**
 * The geometry of a model with the triangles of its lowest layer cut in four, as often as needed for
 * pieces of BASE_PIECE. All of them the same number of times, so no cracks open when they are bent.
 * Positions, normals and texture coordinates are interpolated. Kept for every geometry.
 */
function subdivideBase(geometry) {
    if (subdivided.has(geometry)) return subdivided.get(geometry);
    const source = geometry.index != null ? geometry.toNonIndexed() : geometry;
    const names = ["position", "normal", "uv"].filter((name) => source.attributes[name] != null);
    // all values of a vertex: [[x, y, z], [nx, ny, nz], [u, v]]
    const corner = (i) =>
        names.map((name) => {
            const {array, itemSize} = source.attributes[name];
            return [...array.slice(i * itemSize, (i + 1) * itemSize)];
        });
    const position = source.attributes.position;
    const low = (i) => position.getY(i) <= BASE_LAYER;
    let longest = 0;
    for (let i = 0; i < position.count; i += 3) {
        if (!(low(i) && low(i + 1) && low(i + 2))) continue;
        for (const [a, b] of [
            [i, i + 1],
            [i + 1, i + 2],
            [i + 2, i],
        ]) {
            longest = Math.max(
                longest,
                Math.hypot(position.getX(a) - position.getX(b), position.getZ(a) - position.getZ(b)),
            );
        }
    }
    const levels = longest > BASE_PIECE ? Math.ceil(Math.log2(longest / BASE_PIECE)) : 0;
    if (levels === 0) {
        subdivided.set(geometry, geometry);
        return geometry;
    }
    const out = names.map(() => []);
    const push = (triangle) => triangle.forEach((v) => v.forEach((values, k) => out[k].push(...values)));
    const middle = (a, b) => a.map((values, k) => values.map((value, j) => (value + b[k][j]) / 2));
    const split = (triangle, level) => {
        if (level === 0) {
            push(triangle);
            return;
        }
        const [a, b, c] = triangle;
        const ab = middle(a, b);
        const bc = middle(b, c);
        const ca = middle(c, a);
        split([a, ab, ca], level - 1);
        split([ab, b, bc], level - 1);
        split([ca, bc, c], level - 1);
        split([ab, bc, ca], level - 1);
    };
    for (let i = 0; i < position.count; i += 3) {
        const triangle = [corner(i), corner(i + 1), corner(i + 2)];
        split(triangle, low(i) && low(i + 1) && low(i + 2) ? levels : 0);
    }
    const result = new THREE.BufferGeometry();
    names.forEach((name, k) => {
        result.setAttribute(name, new THREE.Float32BufferAttribute(out[k], source.attributes[name].itemSize));
    });
    subdivided.set(geometry, result);
    return result;
}

/**
 * Lets the lowest layer of a building follow the terrain (see BASE_LAYER), on open places like parks all of
 * it. Only on ground that isn't flat, every changed mesh gets its own geometry then.
 *
 * @param {THREE.Object3D} group - At the height of the building's ground.
 * @param {Object} object - The building, for its cells.
 */
function settleOnGround(group, object, terrain) {
    const whole = OPEN_PLACES.includes(object.type);
    let lowest = Infinity;
    let highest = -Infinity;
    for (const cell of footprint(object.type, object.x, object.y, object.rot)) {
        for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
        ]) {
            const height = terrain.heightAt(cell.x + dx * 0.999, cell.y + dy * 0.999);
            lowest = Math.min(lowest, height);
            highest = Math.max(highest, height);
        }
    }
    if (highest - lowest < FLAT) return;
    group.updateMatrixWorld(true);
    const base = group.position.y;
    group.traverse((child) => {
        if (!child.isMesh) return;
        child.geometry.computeBoundingBox();
        const bottom = child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld).min.y;
        if (!whole && bottom - base > BASE_LAYER) return;
        const geometry = subdivideBase(child.geometry).clone();
        const position = geometry.attributes.position;
        const inverse = child.matrixWorld.clone().invert();
        for (let i = 0; i < position.count; i++) {
            vertex.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
            const above = vertex.y - base;
            if (!whole && above > BASE_LAYER) continue;
            // a hair above the terrain, so the plate doesn't flicker with it
            vertex.y = terrain.heightAt(vertex.x, vertex.z) + above + 0.004;
            vertex.applyMatrix4(inverse);
            position.setXYZ(i, vertex.x, vertex.y, vertex.z);
        }
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        child.geometry = geometry;
    });
}

/**
 * The 3D representation of all objects of a city.
 */
export class CityView {
    group = new THREE.Group();
    meshes = new Map();
    rotors = [];
    highlights = new THREE.Group();
    marked = new Set();
    signs = new THREE.Group();
    pulse = 0;
    time = 0;
    view = null;

    /**
     * @param {import("./terrain.js").Terrain} terrain
     * @param {(name: string) => THREE.Object3D} model - Returns a clone of a model.
     */
    constructor(terrain, model) {
        this.terrain = terrain;
        this.model = model;
        this.group.add(this.highlights, this.signs);
    }

    /**
     * Rebuilds everything. Fast enough for a few hundred objects, so there is no partial update.
     */
    update(objects) {
        for (const mesh of this.meshes.values()) this.group.remove(mesh);
        this.highlight([], []);
        this.meshes.clear();
        this.rotors = [];
        this.occupancy = new Occupancy(objects);
        for (const object of objects) {
            const mesh = this.createMesh(object);
            // the light of lamps and windows falls on what lies on the ground: roads, paths, gardens
            mesh.traverse((child) => child.isMesh && receiveGroundLight(child.material));
            mesh.userData.objectId = object.id;
            this.meshes.set(object.id, mesh);
            this.group.add(mesh);
        }
        if (this.wires != null) {
            this.group.remove(this.wires);
            this.wires.geometry.dispose();
        }
        this.wires = this.createWires(objects);
        this.group.add(this.wires);
        this.objects = objects;
        this.grid = new PowerGrid(objects);
        this.access = accessibleBuildings(objects);
        this.updateSigns();
        this.applyView();
        // the new meshes are marked again
        const marked = [...this.marked];
        this.marked.clear();
        this.mark(marked);
    }

    /**
     * Buildings that are about to go, because they are moved away or demolished: they turn reddish and
     * shine through a bit. An empty list gives them back their own look.
     *
     * @param {number[]} ids
     */
    mark(ids) {
        const wanted = new Set(ids);
        if (wanted.size === this.marked.size && ids.every((id) => this.marked.has(id))) return;
        // the colors of a view lie over the own materials, they come again afterwards
        const view = this.view;
        this.view = null;
        this.applyView();
        for (const [id, mesh] of this.meshes) {
            const was = this.marked.has(id);
            if (was === wanted.has(id)) continue;
            mesh.traverse((child) => {
                if (!child.isMesh) return;
                if (!was) {
                    child.userData.own = child.material;
                    child.material = this.markedMaterial(child.material);
                } else if (child.userData.own != null) {
                    child.material = child.userData.own;
                    delete child.userData.own;
                }
            });
        }
        this.marked = new Set([...wanted].filter((id) => this.meshes.has(id)));
        this.view = view;
        this.applyView();
    }

    markedMaterial(material) {
        this.markedMaterials ??= new Map();
        if (!this.markedMaterials.has(material)) {
            const red = material.clone();
            red.color = red.color.clone().lerp(GHOST_RED, MARK_RED);
            red.transparent = true;
            red.opacity = MARK_OPACITY;
            red.depthWrite = false;
            this.markedMaterials.set(material, red);
        }
        return this.markedMaterials.get(material);
    }

    /** Signs float above the buildings that need power and have none, or that nobody can walk to. */
    updateSigns() {
        this.signs.clear();
        for (const object of this.objects) {
            const kinds = [];
            if (!this.grid.supplied(object)) kinds.push("no_power");
            if (needsAccess(object.type) && !this.access.has(object)) kinds.push("no_access");
            if (kinds.length === 0) continue;
            const mesh = this.meshes.get(object.id);
            mesh.updateMatrixWorld(true);
            const top = new THREE.Box3().setFromObject(mesh).max.y;
            kinds.forEach((kind, index) => {
                const sign = new THREE.Sprite(this.signMaterial(kind));
                sign.scale.set(SIGN_SIZE, SIGN_SIZE, 1);
                const x = mesh.position.x + (index - (kinds.length - 1) / 2) * SIGN_SIZE;
                sign.position.set(x, top + SIGN_LIFT, mesh.position.z);
                sign.userData = {kind, y: top + SIGN_LIFT, phase: object.x + object.y};
                sign.renderOrder = 4;
                this.signs.add(sign);
            });
        }
    }

    signMaterial(kind) {
        this.signMaterials ??= {};
        if (this.signMaterials[kind] == null) {
            const texture = new THREE.TextureLoader().load(`/img/icons/${kind}.png`);
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            texture.colorSpace = THREE.SRGBColorSpace;
            // always seen, also behind a higher building
            this.signMaterials[kind] = new THREE.SpriteMaterial({map: texture, depthTest: false});
        }
        return this.signMaterials[kind];
    }

    /**
     * Map views. "access": the buildings that need a way are green or red, "power": the buildings that need
     * power are green or red, the grid is yellow (red where it isn't connected) with all cables, also under
     * roads, and the reach of the substations. Everything else is grey. null shows the city as it is.
     *
     * @param {"access"|"power"|null} view
     */
    setView(view) {
        this.view = view;
        this.applyView();
    }

    applyView() {
        for (const mesh of this.meshes.values()) {
            mesh.traverse((child) => {
                if (child.userData.material == null) return;
                child.material = child.userData.material;
                delete child.userData.material;
            });
        }
        // a view only shows its own signs
        const kind = {power: "no_power", access: "no_access"}[this.view];
        for (const sign of this.signs.children) sign.visible = kind == null || sign.userData.kind === kind;
        if (this.viewExtras != null) {
            this.group.remove(this.viewExtras);
            this.viewExtras.traverse((child) => child.geometry?.dispose());
            this.viewExtras = null;
        }
        if (this.view == null || this.objects == null) return;
        this.viewMaterials ??= Object.fromEntries(
            Object.entries(VIEW_COLORS).map(([look, color]) => [
                look,
                new THREE.MeshLambertMaterial({color: themeColor(color)}),
            ]),
        );
        for (const object of this.objects) {
            const look = this.viewLook(object);
            if (look == null) continue;
            this.meshes.get(object.id).traverse((child) => {
                if (!child.isMesh) return;
                child.userData.material = child.material;
                child.material = this.viewMaterials[look];
            });
        }
        if (this.view === "power") {
            this.viewExtras = this.powerExtras();
            this.group.add(this.viewExtras);
        }
    }

    /** The color of a building in the view, null keeps its own look. */
    viewLook(object) {
        const building = BUILDINGS[object.type];
        if (this.view === "access") {
            // the ways keep their look, they are what this view is about
            if (building.track === "road" || building.track === "footpath") return null;
            if (!needsAccess(object.type)) return "dim";
            return this.access.has(object) ? "ok" : "bad";
        }
        if (isGridPart(object.type)) return this.grid.connected(object) ? "grid" : "bad";
        if (!(building.powerUse > 0)) return "dim";
        return this.grid.supplied(object) ? "ok" : "bad";
    }

    /** All cables of the power view, also the ones under roads, and how far the substations reach. */
    powerExtras() {
        const extras = new THREE.Group();
        this.viewCableMaterial ??= new THREE.MeshBasicMaterial({color: themeColor("--color-bus"), depthTest: false});
        for (const object of this.objects) {
            if (BUILDINGS[object.type].wire !== "cable") continue;
            const y = this.terrain.heightAt(object.x + 0.5, object.y + 0.5) + 0.05;
            for (const n of AROUND) {
                if (!this.gridAt(object.x + n.x, object.y + n.y)) continue;
                const length = Math.hypot(n.x, n.y) * 0.5;
                const strip = new THREE.Mesh(
                    new THREE.BoxGeometry(VIEW_CABLE_WIDTH, 0.02, length),
                    this.viewCableMaterial,
                );
                strip.position.set(object.x + 0.5 + n.x * 0.25, y, object.y + 0.5 + n.y * 0.25);
                strip.rotation.y = Math.atan2(n.x, n.y);
                strip.renderOrder = 3;
                extras.add(strip);
            }
        }
        this.viewRailMaterial ??= new THREE.LineBasicMaterial({color: themeColor("--color-train")});
        for (const [feeders, material] of [
            [this.grid.feeders, this.reachMaterial()],
            [this.grid.railFeeders, this.viewRailMaterial],
        ]) {
            for (const feeder of feeders) {
                const ring = new THREE.Line(
                    new THREE.BufferGeometry().setFromPoints(this.ringPoints(feeder.at.x, feeder.at.y, feeder.radius)),
                    material,
                );
                extras.add(ring);
            }
        }
        return extras;
    }

    /** Whether something of the power grid is on the cell or in its ground. */
    gridAt(x, y) {
        const above = this.occupancy.get(x, y);
        return (above != null && isGridPart(above.type)) || this.occupancy.under(x, y) != null;
    }

    /**
     * Masts of power lines, with the arms across the line.
     */
    createMast(object, group) {
        const mast = this.model("power_line");
        const across = this.gridAt(object.x - 1, object.y) || this.gridAt(object.x + 1, object.y);
        const along = this.gridAt(object.x, object.y - 1) || this.gridAt(object.x, object.y + 1);
        mast.rotation.y = across && !along ? Math.PI / 2 : 0;
        group.add(mast);
        group.position.y = this.terrain.heightAt(object.x + 0.5, object.y + 0.5);
        group.userData.mast = mast;
        return group;
    }

    /**
     * A cable in the ground shows as a dark line to its neighbours and a marker post. Under roads and
     * rails nothing of it is seen.
     */
    createCable(object, group) {
        if (this.occupancy.get(object.x, object.y) != null) return group;
        group.add(this.model("power_cable"));
        this.cableMaterial ??= new THREE.MeshBasicMaterial({color: themeColor("--color-line")});
        AROUND.forEach((n) => {
            if (!this.gridAt(object.x + n.x, object.y + n.y)) return;
            const length = Math.hypot(n.x, n.y) * 0.5;
            const strip = new THREE.Mesh(new THREE.BoxGeometry(CABLE_WIDTH, 0.01, length), this.cableMaterial);
            strip.position.set(n.x * 0.25, 0.01, n.y * 0.25);
            strip.rotation.y = Math.atan2(n.x, n.y);
            group.add(strip);
        });
        const knot = new THREE.Mesh(
            new THREE.BoxGeometry(CABLE_WIDTH * 1.5, 0.01, CABLE_WIDTH * 1.5),
            this.cableMaterial,
        );
        group.add(knot);
        conformToTerrain(group, this.terrain);
        return group;
    }

    /**
     * The wires between neighbouring masts and from a mast down to the building it ends at.
     */
    createWires(objects) {
        const points = [];
        const attach = (object, [x, height]) => {
            const group = this.meshes.get(object.id);
            const offset = new THREE.Vector3(x, height, 0).applyAxisAngle(UP, group.userData.mast.rotation.y);
            return offset.add(group.position);
        };
        const hang = (a, b) => {
            const sag = a.distanceTo(b) * WIRE_SAG;
            const steps = 6;
            for (let i = 0; i < steps; i++) {
                for (const t of [i / steps, (i + 1) / steps]) {
                    points.push(
                        new THREE.Vector3().lerpVectors(a, b, t).setY(a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t)),
                    );
                }
            }
        };
        for (const object of objects) {
            if (object.type !== "power_line") continue;
            for (const n of AROUND) {
                const other = this.occupancy.get(object.x + n.x, object.y + n.y);
                if (other == null || !isGridPart(other.type)) continue;
                if (other.type === "power_line") {
                    // every pair of masts once
                    if (n.y < 0 || (n.y === 0 && n.x < 0)) continue;
                    MAST_ARMS.forEach((arm) => hang(attach(object, arm), attach(other, arm)));
                } else {
                    const target = this.meshes.get(other.id).position.clone();
                    target.y += 0.45;
                    MAST_ARMS.slice(0, 2).forEach((arm) => hang(attach(object, arm), target));
                }
            }
        }
        this.wireMaterial ??= new THREE.LineBasicMaterial({color: themeColor("--color-black")});
        return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), this.wireMaterial);
    }

    groundY(object) {
        const [w, h] = objectSize(object.type, object.rot);
        let y = -Infinity;
        for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
                y = Math.max(y, this.terrain.cellY(object.x + dx, object.y + dy));
            }
        }
        return y;
    }

    createMesh(object) {
        const [w, h] = objectSize(object.type, object.rot);
        const group = new THREE.Group();
        group.position.set(object.x + w / 2, this.groundY(object), object.y + h / 2);

        const track = BUILDINGS[object.type].track;
        if (isCurve(object)) {
            const curve = this.model(`${track}_curve_${BUILDINGS[object.type].curve}`);
            curve.rotation.y = -object.rot * (Math.PI / 2);
            group.add(curve);
            conformToTerrain(group, this.terrain);
            return group;
        }
        if (track != null) {
            const arms = NEIGHBOURS.map((n) => {
                const other = this.occupancy.get(object.x + n.x, object.y + n.y);
                if (other == null) return false;
                // footpaths lead up to the road and to the doors of the buildings
                if (track === "footpath" && (other.type === "road" || needsAccess(other.type))) return true;
                if (trackOf(other.type) !== track) return false;
                // a curve only connects at its ends
                return !isCurve(other) || curveGeometry(other).ends.some((e) => e.x === object.x && e.y === object.y);
            });
            const water = this.terrain.isWater(object.x, object.y);
            const connected = arms.flatMap((arm, index) => (arm ? [index] : []));
            // a corner is drawn as a curve, the vehicles drive around it the same way
            if (!water && connected.length === 2 && (connected[1] - connected[0]) % 2 === 1) {
                const first = connected[1] - connected[0] === 3 ? connected[1] : connected[0];
                const curve = this.model(`${track}_curve_1`);
                curve.rotation.y = -((first + 1) % 4) * (Math.PI / 2);
                group.add(curve);
                conformToTerrain(group, this.terrain);
                return group;
            }
            group.add(this.model(`${track}_node`));
            arms.forEach((arm, index) => {
                if (!arm) return;
                const mesh = this.model(`${track}_arm`);
                mesh.rotation.y = -index * (Math.PI / 2);
                group.add(mesh);
            });
            if (water) {
                group.position.y = this.terrain.waterLevel(object.x, object.y) + 0.3;
                group.add(this.model("bridge"));
            } else {
                conformToTerrain(group, this.terrain);
            }
            return group;
        }

        const wire = BUILDINGS[object.type].wire;
        if (wire === "line") return this.createMast(object, group);
        if (wire === "cable") return this.createCable(object, group);

        const mesh = this.model(modelName(object.type, object.level, variantOf(object)));
        mesh.rotation.y = -object.rot * (Math.PI / 2);
        group.add(mesh);
        // on a slope the plate of the building lies on the ground instead of cutting into it
        settleOnGround(group, object, this.terrain);
        if (object.type === "wind_turbine") {
            // the head turns into the wind, the rotor turns in it
            const head = new THREE.Group();
            head.position.y = ROTOR[object.level];
            head.userData.yaw = object.rot * (Math.PI / 2);
            const rotor = this.model(modelName("wind_turbine_rotor", object.level));
            rotor.position.z = 0.15;
            // every rotor starts somewhere else
            rotor.rotation.z = object.x + object.y;
            head.add(rotor);
            mesh.add(head);
            this.rotors.push(rotor);
        }
        return group;
    }

    /**
     * A see-through model of the building where it would be built or moved to, so it can be seen which
     * way it stands. Reddish where it can't go.
     *
     * @param {Object|null} object - type, level, x, y and rot; null hides it.
     * @param {boolean} [valid]
     */
    showGhost(object, valid = true) {
        const key = object == null ? null : [object.type, object.level, object.x, object.y, object.rot, valid].join();
        if (key === this.ghostKey) return;
        this.ghostKey = key;
        if (this.ghost != null) {
            this.group.remove(this.ghost);
            this.ghost.traverse((child) => {
                if (child.isMesh) child.material.dispose();
            });
            this.ghost = null;
        }
        if (object == null) return;
        // a wind turbine would put its rotor into the turning ones
        const rotors = this.rotors.length;
        this.ghost = this.createMesh(object);
        this.rotors.length = rotors;
        this.ghost.traverse((child) => {
            if (!child.isMesh) return;
            child.material = child.material.clone();
            child.material.transparent = true;
            child.material.opacity = GHOST_OPACITY;
            child.material.depthWrite = false;
            if (!valid) child.material.color.lerp(GHOST_RED, 0.6);
            child.castShadow = false;
            child.renderOrder = 1;
        });
        this.group.add(this.ghost);
    }

    /**
     * @param {number} dt
     * @param {number} [wind] - Strength of the wind 0 .. 1, the rotors turn faster in gusts.
     * @param {number} [windAngle] - Where the wind blows to, 0 is +x (east).
     */
    animate(dt, wind = 0.6, windAngle = 0) {
        // the rotor looks along +z, it has to look against the wind
        const facing = Math.atan2(-Math.cos(windAngle), -Math.sin(windAngle));
        for (const rotor of this.rotors) {
            rotor.rotation.z += dt * ROTOR_SPEED * (0.3 + wind * 1.4);
            const head = rotor.parent;
            const target = facing + head.userData.yaw;
            const turn = Math.atan2(Math.sin(target - head.rotation.y), Math.cos(target - head.rotation.y));
            head.rotation.y += turn * Math.min(dt * YAW_SPEED, 1);
        }
        if (this.highlights.children.length > 0) {
            this.pulse += dt * PULSE_SPEED;
            this.candidateMaterial.opacity = 0.55 + 0.45 * Math.sin(this.pulse);
        }
        this.time += dt;
        for (const sign of this.signs.children) {
            sign.position.y = sign.userData.y + Math.sin(this.time * 2 + sign.userData.phase) * SIGN_BOB;
        }
    }

    /**
     * A ring on the ground for the reach of a substation that is about to be built, null removes it.
     *
     * @param {{x: number, y: number, radius: number}|null} reach
     */
    showReach(reach) {
        const key = reach == null ? null : `${reach.x},${reach.y},${reach.radius}`;
        if (key === this.reachKey) return;
        this.reachKey = key;
        if (this.reachRing != null) {
            this.group.remove(this.reachRing);
            this.reachRing.geometry.dispose();
            this.reachRing = null;
        }
        if (reach == null) return;
        const points = this.ringPoints(reach.x, reach.y, reach.radius);
        this.reachRing = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), this.reachMaterial());
        this.group.add(this.reachRing);
    }

    /** A circle on the ground, it follows the hills. */
    ringPoints(cx, cy, radius) {
        const points = [];
        const steps = 64;
        for (let i = 0; i <= steps; i++) {
            const angle = (i / steps) * Math.PI * 2;
            const x = cx + Math.cos(angle) * radius;
            const z = cy + Math.sin(angle) * radius;
            points.push(new THREE.Vector3(x, this.terrain.heightAt(x, z) + 0.15, z));
        }
        return points;
    }

    reachMaterial() {
        this.reachLine ??= new THREE.LineBasicMaterial({color: themeColor("--color-bus")});
        return this.reachLine;
    }

    /**
     * Frames around the stations that can be picked for a line, the picked ones get their number.
     *
     * @param {Object[]} candidates
     * @param {number[]} chosen - Ids in the order of the line.
     */
    highlight(candidates, chosen) {
        for (const child of this.highlights.children) child.traverse((c) => c.material?.map?.dispose());
        this.highlights.clear();
        this.candidateMaterial ??= new THREE.MeshBasicMaterial({color: themeColor("--color-win"), transparent: true});
        this.chosenMaterial ??= new THREE.MeshBasicMaterial({color: themeColor("--color-bus")});
        for (const object of candidates) {
            const index = chosen.indexOf(object.id);
            const material = index >= 0 ? this.chosenMaterial : this.candidateMaterial;
            const [w, h] = objectSize(object.type, object.rot);
            const frame = new THREE.Group();
            frame.position.set(object.x + w / 2, this.groundY(object) + FRAME.height / 2 + 0.02, object.y + h / 2);
            const outer = {w: w + FRAME.gap * 2, h: h + FRAME.gap * 2};
            for (const [sx, sz, x, z] of [
                [outer.w, FRAME.thickness, 0, -outer.h / 2],
                [outer.w, FRAME.thickness, 0, outer.h / 2],
                [FRAME.thickness, outer.h, -outer.w / 2, 0],
                [FRAME.thickness, outer.h, outer.w / 2, 0],
            ]) {
                const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, FRAME.height, sz), material);
                bar.position.set(x, 0, z);
                frame.add(bar);
            }
            if (index >= 0) frame.add(numberSprite(index + 1));
            this.highlights.add(frame);
        }
    }
}

/**
 * Number of a picked stop, floating above it.
 */
function numberSprite(number) {
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-black");
    context.fillRect(0, 0, size, size);
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-bus");
    context.fillRect(3, 3, size - 6, size - 6);
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-black");
    context.font = "bold 16px Silkscreen, monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(number), size / 2, size / 2 + 1);
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map: texture, depthTest: false}));
    sprite.position.y = 1.4;
    sprite.scale.set(0.7, 0.7, 1);
    return sprite;
}
