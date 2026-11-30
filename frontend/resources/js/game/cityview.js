import * as THREE from "three";
import {BUILDINGS} from "@shared/balancing.js";
import {objectSize, Occupancy} from "@shared/grid.js";

const NEIGHBOURS = [
    {x: 0, y: -1},
    {x: 1, y: 0},
    {x: 0, y: 1},
    {x: -1, y: 0},
];

// the rotor sits in front of the nacelle, height per level (see the models)
const ROTOR = {1: 1.65, 2: 2.25};
const ROTOR_SPEED = 1.5;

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

    /**
     * @param {import("./terrain.js").Terrain} terrain
     * @param {(name: string) => THREE.Object3D} model - Returns a clone of a model.
     */
    constructor(terrain, model) {
        this.terrain = terrain;
        this.model = model;
    }

    /**
     * Rebuilds everything. Fast enough for a few hundred objects, so there is no partial update.
     */
    update(objects) {
        for (const mesh of this.meshes.values()) this.group.remove(mesh);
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
        if (track != null) {
            group.add(this.model(`${track}_node`));
            NEIGHBOURS.forEach((n, index) => {
                const other = this.occupancy.get(object.x + n.x, object.y + n.y);
                if (other == null || trackOf(other.type) !== track) return;
                const arm = this.model(`${track}_arm`);
                arm.rotation.y = -index * (Math.PI / 2);
                group.add(arm);
            });
            if (this.terrain.isWater(object.x, object.y)) {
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
            const rotor = this.model(modelName("wind_turbine_rotor", object.level));
            rotor.position.set(0, ROTOR[object.level], 0.15);
            // every rotor starts somewhere else
            rotor.rotation.z = object.x + object.y;
            mesh.add(rotor);
            this.rotors.push(rotor);
        }
        return group;
    }

    animate(dt) {
        for (const rotor of this.rotors) rotor.rotation.z += dt * ROTOR_SPEED;
    }
}
