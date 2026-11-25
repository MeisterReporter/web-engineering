import * as THREE from "three";
import {CELL_METERS, GRID_SIZE, HEIGHT_EXAGGERATION, MAX_RELIEF, SEA_LEVEL} from "@shared/balancing.js";
import {cellHeight, cellSlope, isWater} from "@shared/terrain.js";
import {themeColor} from "./theme.js";

const vertexShader = /* glsl */ `
    attribute float height;
    attribute float slope;
    varying float vHeight;
    varying float vSlope;
    varying vec2 vCell;
    varying vec3 vNormal2;

    void main() {
        vHeight = height;
        vSlope = slope;
        vCell = position.xz;
        vNormal2 = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const fragmentShader = /* glsl */ `
    uniform vec3 uWater;
    uniform vec3 uSand;
    uniform vec3 uGrass;
    uniform vec3 uGrassDark;
    uniform vec3 uRock;
    uniform vec3 uSnow;
    uniform vec3 uGrid;
    uniform float uMinHeight;
    uniform float uMaxHeight;
    uniform float uShowGrid;
    uniform vec4 uFootprint;
    uniform vec3 uFootprintColor;
    uniform sampler2D uNoise;
    uniform sampler2D uBlocked;
    varying float vHeight;
    varying float vSlope;
    varying vec2 vCell;
    varying vec3 vNormal2;

    void main() {
        float relative = clamp((vHeight - uMinHeight) / max(uMaxHeight - uMinHeight, 1.0), 0.0, 1.0);
        // retro look: a small nearest filtered noise texture, quantized to a few steps
        float noise = texture2D(uNoise, vCell / 32.0).r;

        vec3 color = mix(uGrass, uGrassDark, 0.35 * step(0.5, noise) + relative * 0.5);
        if (vHeight < 2.0) color = uSand;
        color = mix(color, uRock, step(0.35 - noise * 0.08, vSlope));
        if (relative > 0.85 && vHeight > 1500.0) color = uSnow;
        if (vHeight <= 0.0) color = uWater;

        // contour lines every 10 m
        float contour = fract(vHeight / 10.0);
        color *= 1.0 - 0.12 * step(0.94, contour);

        float light = dot(normalize(vNormal2), normalize(vec3(0.4, 1.0, 0.3)));
        color *= floor((0.55 + 0.45 * light) * 6.0) / 6.0 + 0.1;

        if (uShowGrid > 0.5) {
            vec2 f = fract(vCell);
            float line = step(f.x, 0.04) + step(f.y, 0.04);
            color = mix(color, uGrid, min(line, 1.0) * 0.35);
            float blocked = texture2D(uBlocked, vCell / ${GRID_SIZE}.0).r;
            color = mix(color, uGrid, blocked * 0.35);
        }

        if (vCell.x >= uFootprint.x && vCell.y >= uFootprint.y && vCell.x < uFootprint.x + uFootprint.z && vCell.y < uFootprint.y + uFootprint.w) {
            color = mix(color, uFootprintColor, 0.55);
        }

        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
    }
`;

const waterVertexShader = /* glsl */ `
    varying vec2 vCell;
    void main() {
        vCell = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const waterFragmentShader = /* glsl */ `
    uniform vec3 uWater;
    uniform vec3 uWaterHi;
    uniform float uTime;
    varying vec2 vCell;

    void main() {
        float wave = sin(vCell.x * 1.7 + uTime * 1.3) + sin(vCell.y * 2.3 - uTime * 0.9);
        // hard steps instead of a smooth gradient
        float band = step(1.55, wave);
        gl_FragColor = vec4(mix(uWater, uWaterHi, band * 0.6), 0.85);
        #include <colorspace_fragment>
    }
`;

function createNoiseTexture(seed) {
    const size = 32;
    const pixels = new Uint8Array(size * size * 4);
    let state = seed >>> 0 || 1;
    for (let i = 0; i < size * size; i++) {
        // xorshift, good enough for a texture
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        const value = (state >>> 0) % 4;
        pixels.fill(value * 64, i * 4, i * 4 + 3);
        pixels[i * 4 + 3] = 255;
    }
    const texture = new THREE.DataTexture(pixels, size, size);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = texture.minFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    return texture;
}

/**
 * Converts the real heights into world units. Holds the base height and the exaggeration factor of one field.
 */
export class HeightScale {
    constructor(heights) {
        const min = Math.min(...heights);
        const max = Math.max(...heights);
        this.base = Math.max(min, SEA_LEVEL);
        // Mountains would be way too high with the full factor
        this.factor = Math.min(HEIGHT_EXAGGERATION, (MAX_RELIEF * CELL_METERS) / Math.max(max - this.base, 1));
        this.min = min;
        this.max = max;
    }

    toWorld(height) {
        return Math.max(((height - this.base) * this.factor) / CELL_METERS, -0.5);
    }
}

/**
 * Terrain mesh of a city with the terrain shader and a water plane.
 */
export class Terrain {
    group = new THREE.Group();
    blocked = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);

    /**
     * @param {number[]} heights - Corner heights from the backend.
     * @param {number} seed - City seed, used for the noise texture.
     */
    constructor(heights, seed) {
        this.heights = heights;
        this.scale = new HeightScale(heights);

        const geometry = new THREE.PlaneGeometry(GRID_SIZE, GRID_SIZE, GRID_SIZE, GRID_SIZE);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(GRID_SIZE / 2, 0, GRID_SIZE / 2);
        const position = geometry.attributes.position;
        const heightAttribute = new Float32Array(position.count);
        const slopeAttribute = new Float32Array(position.count);
        for (let i = 0; i < position.count; i++) {
            const x = Math.round(position.getX(i));
            const z = Math.round(position.getZ(i));
            const h = heights[z * (GRID_SIZE + 1) + x];
            position.setY(i, this.scale.toWorld(h));
            heightAttribute[i] = h;
            const cx = Math.min(x, GRID_SIZE - 1);
            const cy = Math.min(z, GRID_SIZE - 1);
            slopeAttribute[i] = cellSlope(heights, cx, cy);
        }
        geometry.setAttribute("height", new THREE.BufferAttribute(heightAttribute, 1));
        geometry.setAttribute("slope", new THREE.BufferAttribute(slopeAttribute, 1));
        geometry.computeVertexNormals();

        this.blockedTexture = new THREE.DataTexture(this.blocked, GRID_SIZE, GRID_SIZE);
        this.blockedTexture.magFilter = this.blockedTexture.minFilter = THREE.NearestFilter;

        this.material = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms: {
                uWater: {value: themeColor("--color-terrain-water")},
                uSand: {value: themeColor("--color-terrain-sand")},
                uGrass: {value: themeColor("--color-terrain-grass")},
                uGrassDark: {value: themeColor("--color-terrain-grass-dark")},
                uRock: {value: themeColor("--color-terrain-rock")},
                uSnow: {value: themeColor("--color-terrain-snow")},
                uGrid: {value: themeColor("--color-grid")},
                uMinHeight: {value: this.scale.min},
                uMaxHeight: {value: this.scale.max},
                uShowGrid: {value: 0},
                uFootprint: {value: new THREE.Vector4(-10, -10, 0, 0)},
                uFootprintColor: {value: themeColor("--color-win")},
                uNoise: {value: createNoiseTexture(seed)},
                uBlocked: {value: this.blockedTexture},
            },
        });
        this.mesh = new THREE.Mesh(geometry, this.material);
        this.group.add(this.mesh);

        if (this.scale.min <= SEA_LEVEL) {
            const water = new THREE.PlaneGeometry(GRID_SIZE, GRID_SIZE);
            water.rotateX(-Math.PI / 2);
            water.translate(GRID_SIZE / 2, this.scale.toWorld(SEA_LEVEL) + 0.02, GRID_SIZE / 2);
            this.waterMaterial = new THREE.ShaderMaterial({
                vertexShader: waterVertexShader,
                fragmentShader: waterFragmentShader,
                transparent: true,
                uniforms: {
                    uWater: {value: themeColor("--color-terrain-water")},
                    uWaterHi: {value: themeColor("--color-terrain-water-hi")},
                    uTime: {value: 0},
                },
            });
            this.group.add(new THREE.Mesh(water, this.waterMaterial));
        }
    }

    /** World height of the center of a cell. */
    cellY(x, y) {
        return this.scale.toWorld(Math.max(cellHeight(this.heights, x, y), SEA_LEVEL));
    }

    /**
     * World height of the terrain surface at a world position. Uses the same two triangles per cell
     * as the PlaneGeometry, so things placed with it lie exactly on the mesh.
     */
    heightAt(wx, wz) {
        const x = Math.min(Math.max(wx, 0), GRID_SIZE - 0.001);
        const z = Math.min(Math.max(wz, 0), GRID_SIZE - 0.001);
        const ix = Math.floor(x);
        const iz = Math.floor(z);
        const fx = x - ix;
        const fz = z - iz;
        const w = GRID_SIZE + 1;
        const corner = (cx, cz) => this.scale.toWorld(this.heights[cz * w + cx]);
        const a = corner(ix, iz);
        const b = corner(ix, iz + 1);
        const c = corner(ix + 1, iz + 1);
        const d = corner(ix + 1, iz);
        if (fx + fz <= 1) {
            return a + (d - a) * fx + (b - a) * fz;
        }
        return c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
    }

    isWater(x, y) {
        return isWater(this.heights, x, y);
    }

    /**
     * Turns the build grid on or off. `isBlocked(x, y)` decides which cells are darkened.
     */
    showGrid(show, isBlocked) {
        this.material.uniforms.uShowGrid.value = show ? 1 : 0;
        if (show && isBlocked != null) {
            for (let y = 0; y < GRID_SIZE; y++) {
                for (let x = 0; x < GRID_SIZE; x++) {
                    this.blocked[(y * GRID_SIZE + x) * 4] = isBlocked(x, y) ? 255 : 0;
                }
            }
            this.blockedTexture.needsUpdate = true;
        }
    }

    /**
     * Highlights the cells of a footprint, e.g. where a building would be placed.
     */
    setFootprint(x, y, w, h, valid) {
        this.material.uniforms.uFootprint.value.set(x, y, w, h);
        this.material.uniforms.uFootprintColor.value = themeColor(valid ? "--color-win" : "--color-lose");
    }

    clearFootprint() {
        this.material.uniforms.uFootprint.value.set(-10, -10, 0, 0);
    }

    update(time) {
        if (this.waterMaterial != null) {
            this.waterMaterial.uniforms.uTime.value = time;
        }
    }
}
