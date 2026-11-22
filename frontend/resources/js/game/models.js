import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

const loader = new GLTFLoader();
const cache = new Map();

/**
 * Loads a model from /models once and returns it. All textures use NearestFilter for the pixel look.
 *
 * @param {string} name - File name without ".glb".
 * @returns {Promise<THREE.Object3D>}
 */
export function loadModel(name) {
    if (!cache.has(name)) {
        cache.set(
            name,
            loader.loadAsync(`/models/${name}.glb`).then((gltf) => {
                gltf.scene.traverse((child) => {
                    if (!child.isMesh) return;
                    child.castShadow = true;
                    child.receiveShadow = true;
                    const map = child.material.map;
                    if (map != null) {
                        map.magFilter = THREE.NearestFilter;
                        map.minFilter = THREE.NearestFilter;
                        map.generateMipmaps = false;
                        map.needsUpdate = true;
                    }
                });
                return gltf.scene;
            }),
        );
    }
    return cache.get(name);
}

/**
 * Loads all given models, afterwards `model(name)` can be used synchronously.
 */
export async function preloadModels(names) {
    await Promise.all(names.map(loadModel));
    for (const name of names) {
        loaded.set(name, await cache.get(name));
    }
}

const loaded = new Map();

/**
 * Returns a clone of a preloaded model.
 */
export function model(name) {
    const source = loaded.get(name);
    if (source == null) {
        console.warn("model: not preloaded " + name);
        return new THREE.Group();
    }
    return source.clone();
}
