import * as THREE from "three";
import {BUILDINGS} from "@shared/balancing.js";
import {objectSize, Occupancy} from "@shared/grid.js";

const NEIGHBOURS = [
    {x: 0, y: -1},
    {x: 1, y: 0},
    {x: 0, y: 1},
    {x: -1, y: 0},
];

/**
 * Model of a building at a level, every level has its own model.
 */
function modelName(type, level = 1) {
    return level > 1 ? `${type}_${level}` : type;
}

export const MODEL_NAMES = ["road_node", "road_arm", "rail_node", "rail_arm", "bridge"];
for (const [type, building] of Object.entries(BUILDINGS)) {
    if (building.track != null) continue;
    for (let level = 1; level <= building.maxLevel; level++) MODEL_NAMES.push(modelName(type, level));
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

        const mesh = this.model(modelName(object.type, object.level));
        mesh.rotation.y = -object.rot * (Math.PI / 2);
        group.add(mesh);
        return group;
    }
}
