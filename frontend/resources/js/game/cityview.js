import * as THREE from "three";
import {BUILDINGS} from "@shared/balancing.js";
import {objectSize, Occupancy} from "@shared/grid.js";
import {curveGeometry, isCurve} from "@shared/tracks.js";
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

export const MODEL_NAMES = ["road_node", "road_arm", "rail_node", "rail_arm", "bridge"];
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

/**
 * The 3D representation of all objects of a city.
 */
export class CityView {
    group = new THREE.Group();
    meshes = new Map();
    rotors = [];
    highlights = new THREE.Group();
    pulse = 0;

    /**
     * @param {import("./terrain.js").Terrain} terrain
     * @param {(name: string) => THREE.Object3D} model - Returns a clone of a model.
     */
    constructor(terrain, model) {
        this.terrain = terrain;
        this.model = model;
        this.group.add(this.highlights);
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
            mesh.userData.objectId = object.id;
            this.meshes.set(object.id, mesh);
            this.group.add(mesh);
        }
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
                if (other == null || trackOf(other.type) !== track) return false;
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

        const mesh = this.model(modelName(object.type, object.level, variantOf(object)));
        mesh.rotation.y = -object.rot * (Math.PI / 2);
        group.add(mesh);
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
