import * as THREE from "three";
import {GRID_SIZE} from "@shared/balancing.js";

// The light on the ground at night: street lamps and the light that falls out of houses and shops. It is
// painted into a texture over the whole city that only the ground reads: the terrain and every face of a
// model that looks up and lies just above the terrain (roads, rails, paths, the gardens of the houses). So
// it lies on the ground like a decal, follows every slope and never shows on walls or roofs.

// pixels per cell, the same as the ground, the rings of light have its pixels
const PIXELS = 8;
const SIZE = GRID_SIZE * PIXELS;
// rings of light instead of a smooth fade, like in a pixel picture
const RINGS = 4;
// only faces that look up get light, not the sides of a curb, and only this close above the terrain
const UP = 0.6;
const ABOVE = 0.15;

const data = new Uint8Array(SIZE * SIZE * 4);
const sum = new Float32Array(SIZE * SIZE * 3);
const texture = new THREE.DataTexture(data, SIZE, SIZE);
texture.magFilter = THREE.NearestFilter;
texture.minFilter = THREE.NearestFilter;
texture.generateMipmaps = false;
texture.needsUpdate = true;

// the height of the terrain at the corners of the cells, for what lies just above it
const heights = new Float32Array((GRID_SIZE + 1) * (GRID_SIZE + 1));
const heightTexture = new THREE.DataTexture(heights, GRID_SIZE + 1, GRID_SIZE + 1, THREE.RedFormat, THREE.FloatType);
heightTexture.magFilter = THREE.NearestFilter;
heightTexture.minFilter = THREE.NearestFilter;
heightTexture.generateMipmaps = false;
heightTexture.needsUpdate = true;

/** Shared by all materials that show the light, uNight is 0 by day and 1 at night. */
export const groundLightUniforms = {
    uGroundLight: {value: texture},
    uGroundHeight: {value: heightTexture},
    uNight: {value: 0},
};

/**
 * The terrain of the city: world height of every corner of the cells, row by row.
 *
 * @param {(x: number, z: number) => number} heightAt
 */
export function setGroundHeights(heightAt) {
    for (let z = 0; z <= GRID_SIZE; z++) {
        for (let x = 0; x <= GRID_SIZE; x++) heights[z * (GRID_SIZE + 1) + x] = heightAt(x, z);
    }
    heightTexture.needsUpdate = true;
}

// height of the terrain between the corners, for the vertex shader of the models
const groundHeightChunk = /* glsl */ `
    uniform sampler2D uGroundHeight;
    float groundHeight(vec2 p) {
        vec2 c = clamp(p, vec2(0.0), vec2(${GRID_SIZE}.0 - 0.001));
        ivec2 i = ivec2(floor(c));
        vec2 f = fract(c);
        float a = texelFetch(uGroundHeight, i, 0).r;
        float b = texelFetch(uGroundHeight, i + ivec2(1, 0), 0).r;
        float d = texelFetch(uGroundHeight, i + ivec2(0, 1), 0).r;
        float e = texelFetch(uGroundHeight, i + ivec2(1, 1), 0).r;
        return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
    }
`;

/** GLSL for the terrain: the light at a point of the city in cells. */
export const groundLightChunk = /* glsl */ `
    uniform sampler2D uGroundLight;
    uniform float uNight;
    vec3 groundLight(vec2 cell) {
        return texture2D(uGroundLight, cell / ${GRID_SIZE}.0).rgb * uNight;
    }
`;

/**
 * Paints the pools of light. Where they overlap, the light adds up.
 *
 * @param {{x: number, z: number, radius: number, color: THREE.Color}[]} pools - Middle and radius in cells.
 */
export function paintGroundLight(pools) {
    sum.fill(0);
    for (const {x, z, radius, color} of pools) {
        const x0 = Math.max(Math.floor((x - radius) * PIXELS), 0);
        const x1 = Math.min(Math.ceil((x + radius) * PIXELS), SIZE - 1);
        const z0 = Math.max(Math.floor((z - radius) * PIXELS), 0);
        const z1 = Math.min(Math.ceil((z + radius) * PIXELS), SIZE - 1);
        for (let pz = z0; pz <= z1; pz++) {
            for (let px = x0; px <= x1; px++) {
                // the middle of the pixel decides
                const r = Math.hypot((px + 0.5) / PIXELS - x, (pz + 0.5) / PIXELS - z) / radius;
                const light = Math.floor(Math.max(1 - r, 0) * RINGS) / RINGS;
                if (light <= 0) continue;
                const i = (pz * SIZE + px) * 3;
                sum[i] += color.r * light;
                sum[i + 1] += color.g * light;
                sum[i + 2] += color.b * light;
            }
        }
    }
    for (let i = 0; i < SIZE * SIZE; i++) {
        data[i * 4] = Math.min(sum[i * 3] * 255, 255);
        data[i * 4 + 1] = Math.min(sum[i * 3 + 1] * 255, 255);
        data[i * 4 + 2] = Math.min(sum[i * 3 + 2] * 255, 255);
        data[i * 4 + 3] = 255;
    }
    texture.needsUpdate = true;
}

const patched = new WeakSet();

/**
 * Lets a material of the models in the city show the light on the faces that look up and lie on the
 * ground. Every material only once, the clones of a model share it.
 */
export function receiveGroundLight(material) {
    if (patched.has(material)) return;
    patched.add(material);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, groundLightUniforms);
        shader.vertexShader = shader.vertexShader
            .replace(
                "#include <common>",
                `#include <common>\n${groundHeightChunk}\nvarying vec2 vGroundCell;\nvarying float vGroundLit;`,
            )
            .replace(
                "#include <worldpos_vertex>",
                `#include <worldpos_vertex>
                vec3 groundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
                float groundUp = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz).y;
                vGroundCell = groundWorld.xz;
                vGroundLit = step(${UP}, groundUp) * step(groundWorld.y - groundHeight(groundWorld.xz), ${ABOVE});`,
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                "#include <common>",
                `#include <common>\n${groundLightChunk}\nvarying vec2 vGroundCell;\nvarying float vGroundLit;`,
            )
            .replace(
                "#include <dithering_fragment>",
                `#include <dithering_fragment>
                gl_FragColor.rgb += groundLight(vGroundCell) * step(0.5, vGroundLit);`,
            );
    };
    material.needsUpdate = true;
}
