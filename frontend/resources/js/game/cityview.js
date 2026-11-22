import * as THREE from "three";
import {BUILDINGS, SEA_LEVEL} from "@shared/balancing.js";
import {objectSize, Occupancy} from "@shared/grid.js";

const NEIGHBOURS = [
    {x: 0, y: -1},
    {x: 1, y: 0},
    {x: 0, y: 1},
    {x: -1, y: 0},
];

export const MODEL_NAMES = [
    "road_node",
    "road_arm",
    "rail_node",
    "rail_arm",
    "bridge",
    ...Object.keys(BUILDINGS).filter((type) => BUILDINGS[type].track == null),
];

/**
 * Track type ("road" or "rail") an object connects to, or null.
 */
function trackOf(type) {
    return BUILDINGS[type].track ?? BUILDINGS[type].connects ?? null;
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
                group.position.y = this.terrain.scale.toWorld(SEA_LEVEL) + 0.3;
                group.add(this.model("bridge"));
            }
            return group;
        }

        const mesh = this.model(object.type);
        mesh.rotation.y = -object.rot * (Math.PI / 2);
        // higher levels are a bit taller
        mesh.scale.y = 1 + 0.2 * ((object.level ?? 1) - 1);
        group.add(mesh);
        return group;
    }
}
