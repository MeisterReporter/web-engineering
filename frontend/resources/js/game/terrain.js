import * as THREE from "three";
import {CELL_METERS, GRID_SIZE, HEIGHT_EXAGGERATION, MAX_RELIEF, SEA_LEVEL} from "@shared/balancing.js";
import {cellHeight, cellSlope, isWater} from "@shared/terrain.js";
import {groundLightChunk, groundLightUniforms, setGroundHeights} from "./groundlight.js";
import {themeColor} from "./theme.js";

// Ground types, same order as the tiles in /img/terrain.png
const GRASS = 0;
const EARTH = 1;
const STONE = 2;
const SAND = 3;
const SNOW = 4;
const SURFACES = 5;

// Above this slope there is no grass anymore
const STEEP_SLOPE = 0.3;
// Sand only on flat cells next to water
const BEACH_SLOPE = 0.08;
// Steep cells in the upper part of the field are stone, in the lower part earth
const STONE_HEIGHT = 0.45;
const SNOW_HEIGHT = 1500;
// Riverbeds are lowered a bit, so the terrain doesn't poke through the water
const RIVERBED_DEPTH = 0.12;
// pixels of the water per cell and how far from the shore the water gets dark
const WATER_PIXELS = 8;
const SHORE_CELLS = 4;

const vertexShader = /* glsl */ `
    attribute float height;
    varying float vHeight;
    varying vec2 vCell;
    varying vec3 vNormal2;

    void main() {
        vHeight = height;
        vCell = position.xz;
        vNormal2 = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const fragmentShader = /* glsl */ `
    uniform vec3 uColors[${SURFACES}];
    uniform vec3 uGrid;
    uniform float uShowGrid;
    uniform vec4 uFootprint;
    uniform vec3 uFootprintColor;
    uniform sampler2D uSurface;
    uniform sampler2D uAtlas;
    uniform sampler2D uBlocked;
    uniform vec3 uLight;
    varying float vHeight;
    varying vec2 vCell;
    varying vec3 vNormal2;
    ${groundLightChunk}

    void main() {
        vec2 cell = vCell / ${GRID_SIZE}.0;
        float surface = floor(texture2D(uSurface, cell).r * 255.0 / 40.0 + 0.5);
        // one 8x8 pixel tile of the atlas per cell
        vec2 inCell = clamp(fract(vCell), 0.001, 0.999);
        float detail = texture2D(uAtlas, vec2((surface + inCell.x) / ${SURFACES}.0, inCell.y)).r;

        vec3 color = uColors[0];
        for (int i = 1; i < ${SURFACES}; i++) {
            if (abs(surface - float(i)) < 0.5) color = uColors[i];
        }
        color *= 0.45 + detail * 1.1;

        // contour lines every 10 m
        float contour = fract(vHeight / 10.0);
        color *= 1.0 - 0.12 * step(0.94, contour);

        float light = dot(normalize(vNormal2), normalize(vec3(0.4, 1.0, 0.3)));
        color *= floor((0.55 + 0.45 * light) * 6.0) / 6.0 + 0.1;
        // time of day
        color *= uLight;

        if (uShowGrid > 0.5) {
            vec2 f = fract(vCell);
            float line = step(f.x, 0.04) + step(f.y, 0.04);
            color = mix(color, uGrid, min(line, 1.0) * 0.35);
            float blocked = texture2D(uBlocked, cell).r;
            color = mix(color, uGrid, blocked * 0.35);
        }

        if (vCell.x >= uFootprint.x && vCell.y >= uFootprint.y && vCell.x < uFootprint.x + uFootprint.z && vCell.y < uFootprint.y + uFootprint.w) {
            color = mix(color, uFootprintColor, 0.55);
        }

        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
        // lamps and windows at night
        gl_FragColor.rgb += groundLight(vCell);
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
    uniform vec3 uFoam;
    uniform sampler2D uShore;
    uniform float uTime;
    uniform vec3 uLight;
    varying vec2 vCell;

    float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
        // ${WATER_PIXELS} pixels per cell like the ground, everything is computed for the middle of a pixel
        vec2 pixel = floor(vCell * ${WATER_PIXELS}.0);
        vec2 p = (pixel + 0.5) / ${WATER_PIXELS}.0;
        // cells to the shore, smooth between the cells
        float shore = texture2D(uShore, p / ${GRID_SIZE}.0).r * ${SHORE_CELLS}.0;

        // shallow water near the shore is lighter, in three bands like a pixel palette
        float depth = floor(smoothstep(0.7, 3.2, shore) * 3.0 + 0.5) / 3.0;
        vec3 color = mix(mix(uWater, uWaterHi, 0.45), uWater * 0.85, depth);

        // short wave crests that wander with the time
        float wave = sin(p.x * 2.6 + sin(p.y * 1.3 + uTime * 0.7) * 1.4 + uTime * 1.5) * sin(p.y * 5.1 - uTime * 1.1 + p.x * 0.5);
        float crest = step(0.86, wave) * step(0.35, hash(pixel));
        color = mix(color, uWaterHi, crest * 0.7);

        // spray at the shore, its edge comes and goes like breaking waves
        float surf = 0.62 + 0.18 * sin(uTime * 1.8 + p.x * 1.7 + p.y * 1.3) + 0.12 * hash(pixel + floor(uTime * 3.0));
        float foam = step(shore, surf);
        float spray = step(shore, surf + 0.25) * step(0.72, hash(pixel + floor(uTime * 4.0)));
        color = mix(color, uFoam, max(foam, spray * 0.8));

        // the sun glitters on single pixels, only by day
        float day = clamp((uLight.r + uLight.g + uLight.b) / 3.0 - 0.4, 0.0, 1.0);
        float glitter = step(0.996, hash(pixel + floor(uTime * 2.0))) * day;
        color = mix(color, vec3(1.0), glitter);

        gl_FragColor = vec4(color * uLight, 0.88 + 0.1 * foam);
        #include <colorspace_fragment>
    }
`;

function nearestTexture(texture) {
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
}

const atlas = nearestTexture(new THREE.TextureLoader().load("/img/terrain.png"));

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
 * Terrain mesh of a city with the terrain shader and the water surfaces.
 */
export class Terrain {
    group = new THREE.Group();
    blocked = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);

    /**
     * @param {import("@shared/terrain.js").Field} field - Heights and water of the city.
     * @param {number} seed - City seed.
     */
    constructor(field, seed) {
        this.field = field;
        this.heights = field.heights;
        this.seed = seed;
        this.scale = new HeightScale(this.heights);
        this.waterLevels = this.computeWaterLevels();

        const surfaces = this.computeSurfaces();
        this.surfaceTexture = nearestTexture(new THREE.DataTexture(surfaces, GRID_SIZE, GRID_SIZE));
        this.blockedTexture = nearestTexture(new THREE.DataTexture(this.blocked, GRID_SIZE, GRID_SIZE));

        this.mesh = new THREE.Mesh(this.createGeometry(), this.createMaterial());
        this.mesh.receiveShadow = true;
        setGroundHeights((x, z) => this.heightAt(x, z));
        this.group.add(this.mesh);
        this.group.add(this.createWater());
    }

    /**
     * World height of the water surface per cell, null for land.
     */
    computeWaterLevels() {
        const levels = new Array(GRID_SIZE * GRID_SIZE).fill(null);
        const w = GRID_SIZE + 1;
        for (let y = 0; y < GRID_SIZE; y++) {
            for (let x = 0; x < GRID_SIZE; x++) {
                if (!isWater(this.field, x, y)) continue;
                if (cellHeight(this.heights, x, y) <= SEA_LEVEL) {
                    levels[y * GRID_SIZE + x] = this.scale.toWorld(SEA_LEVEL);
                    continue;
                }
                const corners = [
                    this.heights[y * w + x],
                    this.heights[y * w + x + 1],
                    this.heights[(y + 1) * w + x],
                    this.heights[(y + 1) * w + x + 1],
                ];
                levels[y * GRID_SIZE + x] = this.scale.toWorld(Math.min(...corners));
            }
        }
        return levels;
    }

    /**
     * Ground type per cell, as red channel of a texture (type * 40).
     */
    computeSurfaces() {
        const data = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);
        // distance to the next water cell, only 0, 1 and "far" are interesting
        const nearWater = (x, y) => {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = x + dx;
                    const ny = y + dy;
                    if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
                    if (this.waterLevels[ny * GRID_SIZE + nx] != null) return true;
                }
            }
            return false;
        };
        const range = Math.max(this.scale.max - this.scale.base, 1);
        for (let y = 0; y < GRID_SIZE; y++) {
            for (let x = 0; x < GRID_SIZE; x++) {
                const height = cellHeight(this.heights, x, y);
                const slope = cellSlope(this.heights, x, y);
                const relative = (height - this.scale.base) / range;
                let surface = GRASS;
                if (this.waterLevels[y * GRID_SIZE + x] != null) {
                    surface = SAND;
                } else if (height > SNOW_HEIGHT && relative > 0.85) {
                    surface = SNOW;
                } else if (slope > STEEP_SLOPE) {
                    surface = relative > STONE_HEIGHT ? STONE : EARTH;
                } else if (slope < BEACH_SLOPE && nearWater(x, y)) {
                    surface = SAND;
                }
                const i = (y * GRID_SIZE + x) * 4;
                data[i] = surface * 40;
                data[i + 3] = 255;
            }
        }
        return data;
    }

    createGeometry() {
        const geometry = new THREE.PlaneGeometry(GRID_SIZE, GRID_SIZE, GRID_SIZE, GRID_SIZE);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(GRID_SIZE / 2, 0, GRID_SIZE / 2);
        const position = geometry.attributes.position;
        const heightAttribute = new Float32Array(position.count);
        for (let i = 0; i < position.count; i++) {
            const x = Math.round(position.getX(i));
            const z = Math.round(position.getZ(i));
            const h = this.heights[z * (GRID_SIZE + 1) + x];
            let y = this.scale.toWorld(h);
            // vertices at rivers and lakes go below the water surface
            for (const [cx, cz] of [
                [x - 1, z - 1],
                [x, z - 1],
                [x - 1, z],
                [x, z],
            ]) {
                if (cx < 0 || cz < 0 || cx >= GRID_SIZE || cz >= GRID_SIZE) continue;
                const level = this.waterLevels[cz * GRID_SIZE + cx];
                if (level != null) y = Math.min(y, level - RIVERBED_DEPTH);
            }
            position.setY(i, y);
            heightAttribute[i] = h;
        }
        geometry.setAttribute("height", new THREE.BufferAttribute(heightAttribute, 1));
        geometry.computeVertexNormals();
        return geometry;
    }

    createMaterial() {
        this.material = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms: {
                uColors: {
                    value: [
                        themeColor("--color-terrain-grass"),
                        themeColor("--color-terrain-earth"),
                        themeColor("--color-terrain-rock"),
                        themeColor("--color-terrain-sand"),
                        themeColor("--color-terrain-snow"),
                    ],
                },
                uGrid: {value: themeColor("--color-grid")},
                uShowGrid: {value: 0},
                uFootprint: {value: new THREE.Vector4(-10, -10, 0, 0)},
                uFootprintColor: {value: themeColor("--color-win")},
                uSurface: {value: this.surfaceTexture},
                uAtlas: {value: atlas},
                uBlocked: {value: this.blockedTexture},
                uLight: {value: new THREE.Color(1, 1, 1)},
                ...groundLightUniforms,
            },
        });
        return this.material;
    }

    /**
     * Distance of every water cell to the next land in cells (up to SHORE_CELLS), 0 on land. Filtered
     * linearly, so the shader gets a smooth line along the shore.
     */
    computeShore() {
        const distance = new Float32Array(GRID_SIZE * GRID_SIZE).fill(SHORE_CELLS);
        let queue = [];
        for (let y = 0; y < GRID_SIZE; y++) {
            for (let x = 0; x < GRID_SIZE; x++) {
                if (this.waterLevels[y * GRID_SIZE + x] == null) {
                    distance[y * GRID_SIZE + x] = 0;
                    queue.push([x, y]);
                }
            }
        }
        for (let step = 1; step < SHORE_CELLS && queue.length > 0; step++) {
            const next = [];
            for (const [x, y] of queue) {
                for (const [dx, dy] of [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                    [1, 1],
                    [-1, 1],
                    [1, -1],
                    [-1, -1],
                ]) {
                    const nx = x + dx;
                    const ny = y + dy;
                    if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
                    if (distance[ny * GRID_SIZE + nx] <= step) continue;
                    distance[ny * GRID_SIZE + nx] = step;
                    next.push([nx, ny]);
                }
            }
            queue = next;
        }
        const data = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);
        distance.forEach((d, i) => {
            data[i * 4] = Math.round((d / SHORE_CELLS) * 255);
            data[i * 4 + 3] = 255;
        });
        const texture = new THREE.DataTexture(data, GRID_SIZE, GRID_SIZE);
        texture.magFilter = THREE.LinearFilter;
        texture.minFilter = THREE.LinearFilter;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * One flat quad per water cell, at sea level or at the level of the river.
     */
    createWater() {
        const positions = [];
        for (let y = 0; y < GRID_SIZE; y++) {
            for (let x = 0; x < GRID_SIZE; x++) {
                const level = this.waterLevels[y * GRID_SIZE + x];
                if (level == null) continue;
                const h = level + 0.02;
                positions.push(x, h, y, x, h, y + 1, x + 1, h, y);
                positions.push(x + 1, h, y, x, h, y + 1, x + 1, h, y + 1);
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        this.waterMaterial = new THREE.ShaderMaterial({
            vertexShader: waterVertexShader,
            fragmentShader: waterFragmentShader,
            transparent: true,
            uniforms: {
                uWater: {value: themeColor("--color-terrain-water")},
                uWaterHi: {value: themeColor("--color-terrain-water-hi")},
                uFoam: {value: themeColor("--color-ink")},
                uShore: {value: this.computeShore()},
                uTime: {value: 0},
                uLight: {value: new THREE.Color(1, 1, 1)},
            },
        });
        return new THREE.Mesh(geometry, this.waterMaterial);
    }

    /** World height of the center of a cell, for water cells the water surface. */
    cellY(x, y) {
        const level = this.waterLevels[y * GRID_SIZE + x];
        if (level != null) return level;
        return this.scale.toWorld(cellHeight(this.heights, x, y));
    }

    /** World height of the water surface of a cell (bridges are built above it). */
    waterLevel(x, y) {
        return this.waterLevels[y * GRID_SIZE + x] ?? this.cellY(x, y);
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
        const level = this.waterLevels[iz * GRID_SIZE + ix];
        if (level != null) return level;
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
        return isWater(this.field, x, y);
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

    /**
     * Light of the time of day on the ground and the water.
     */
    setLight(color) {
        this.material.uniforms.uLight.value.copy(color);
        this.waterMaterial.uniforms.uLight.value.copy(color);
    }

    update(time) {
        this.waterMaterial.uniforms.uTime.value = time;
    }
}
