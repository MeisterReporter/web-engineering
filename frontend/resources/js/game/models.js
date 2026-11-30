import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

const loader = new GLTFLoader();
const cache = new Map();

// colors of the textures that shine at night: windows, head lights and tail lights, and how they shine
const GLOW = [
    {from: [111, 184, 232], to: [255, 214, 140]},
    {from: [61, 127, 184], to: [230, 180, 110]},
    {from: [255, 244, 176], to: [255, 244, 176]},
    {from: [255, 74, 58], to: [255, 60, 40]},
];
const glowing = new Set();

/**
 * Lets the windows and lights of a material shine at night: a texture with only these pixels is used as
 * emissive map, its strength is set with setGlow.
 */
function addGlow(material) {
    const image = material.map?.image;
    if (glowing.has(material) || image == null || image.width == null) return;
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", {willReadFrequently: true});
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    let found = false;
    for (let i = 0; i < pixels.data.length; i += 4) {
        const color = [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]];
        const glow = GLOW.find(({from}) => from.every((c, k) => Math.abs(c - color[k]) <= 4));
        const to = glow?.to ?? [0, 0, 0];
        found ||= glow != null;
        pixels.data.set([...to, 255], i);
    }
    if (!found) return;
    context.putImageData(pixels, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.flipY = material.map.flipY;
    texture.colorSpace = THREE.SRGBColorSpace;
    material.emissive = new THREE.Color(1, 1, 1);
    material.emissiveMap = texture;
    material.emissiveIntensity = 0;
    material.needsUpdate = true;
    glowing.add(material);
}

/**
 * Strength of the windows and lights, 0 by day, 1 at night.
 */
export function setGlow(level) {
    for (const material of glowing) material.emissiveIntensity = level;
}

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
                        addGlow(child.material);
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
