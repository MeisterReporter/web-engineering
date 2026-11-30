import * as THREE from "three";
import {BUILDINGS, GRID_SIZE} from "@shared/balancing.js";
import {objectSize} from "@shared/grid.js";
import {pollutionGrid} from "@shared/pollution.js";
import {isCurve} from "@shared/tracks.js";
import {themeColor} from "./theme.js";

// Places in the models (x, height, z, the models look along -z) where something comes out, per level
const CHIMNEYS = {
    industrial: {
        1: [[0.7, 1.24, -0.6]],
        2: [[0.75, 1.44, -0.6]],
        3: [
            [0.75, 1.64, -0.6],
            [0.75, 1.64, -0.3],
        ],
    },
    power_plant: {1: [[0.75, 1.09, 0]], 2: [[0.75, 1.24, 0]], 3: [[0.75, 1.39, 0]]},
};
const COOLING_TOWERS = {
    1: [[-0.4, 0.94, -0.35]],
    2: [
        [-0.45, 0.94, -0.4],
        [0.15, 0.94, -0.55],
    ],
    3: [
        [-0.45, 0.94, -0.4],
        [0.15, 0.94, -0.55],
    ],
};
const COAL_HEAPS = {
    1: [[-0.4, 0.3, -0.4]],
    2: [
        [-0.4, 0.3, -0.4],
        [0.45, 0.25, -0.35],
    ],
};
const OUTFLOWS = {
    1: [
        [-0.5, 0.12, 0.95],
        [0.1, 0.12, 0.95],
    ],
    2: [
        [-0.6, 0.12, 0.95],
        [-0.2, 0.12, 0.95],
        [0.2, 0.12, 0.95],
    ],
};
// the dirtiest building, its smoke is nearly black
const DIRTIEST = 5000;

const LIGHT_SMOKE = new THREE.Color(0.72, 0.73, 0.76);
const DARK_SMOKE = new THREE.Color(0.09, 0.09, 0.11);
const STEAM = new THREE.Color(0.92, 0.94, 0.97);
const DUST = new THREE.Color(0.33, 0.29, 0.25);
const SPRAY = new THREE.Color(0.6, 0.82, 1);
const FOAM = new THREE.Color(0.95, 0.98, 1);
const GUST = new THREE.Color(1, 1, 1);

const HOMES = ["residential", "house_small", "apartment", "villa", "highrise", "hotel"];
const STATIONS = ["bus_stop", "train_station", "airport"];
// shops, offices and places to go are lit with cold light
const LIT = ["destination", "city"];

/**
 * Smoke of something that is this dirty (0 clean .. 1 dirtiest): dirtier smoke is darker and thicker.
 */
export function smokeLook(dirt) {
    const d = Math.min(Math.max(dirt, 0), 1);
    return {color: LIGHT_SMOKE.clone().lerp(DARK_SMOKE, Math.sqrt(d)), alpha: 0.5 + 0.45 * d, rate: 1.5 + 3.5 * d};
}

function rotated([x, y, z], rot) {
    return new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), -rot * (Math.PI / 2));
}

const smogVertexShader = /* glsl */ `
    varying vec2 vCell;
    void main() {
        vCell = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const smogFragmentShader = /* glsl */ `
    uniform sampler2D uSmog;
    uniform vec2 uDrift;
    uniform float uLayer;
    uniform vec3 uLight;
    uniform vec3 uThin;
    uniform vec3 uThick;
    varying vec2 vCell;

    float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
    }

    void main() {
        // in pixels of a quarter cell, like the pixels of the ground
        vec2 p = (floor(vCell * 4.0) + 0.5) / 4.0;
        float density = texture2D(uSmog, p / ${GRID_SIZE}.0).r;
        if (density < 0.04) discard;
        vec2 q = p * 0.4 + uDrift + uLayer * 7.3;
        float cloud = noise(q) * 0.65 + noise(q * 2.3) * 0.35;
        // in hard steps, so the haze has edges like a pixel cloud
        float alpha = floor(density * (0.3 + 0.7 * cloud) * 4.0) / 4.0 * (0.7 - uLayer * 0.2);
        if (alpha <= 0.0) discard;
        gl_FragColor = vec4(mix(uThin, uThick, density) * uLight, alpha);
        #include <colorspace_fragment>
    }
`;

const poolVertexShader = /* glsl */ `
    varying vec2 vUv;
    varying vec3 vColor;
    void main() {
        vUv = uv;
        vColor = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }
`;

const poolFragmentShader = /* glsl */ `
    uniform float uNight;
    varying vec2 vUv;
    varying vec3 vColor;

    void main() {
        float r = length(vUv - 0.5) * 2.0;
        // rings of light instead of a smooth fade, like in a pixel picture
        float light = floor(clamp(1.0 - r, 0.0, 1.0) * 4.0) / 4.0;
        if (light <= 0.0 || uNight <= 0.0) discard;
        gl_FragColor = vec4(vColor * light * uNight, 1.0);
    }
`;

/**
 * Everything in the city that moves by itself or shines: smoke of chimneys, steam of the cooling towers,
 * spray at the hydro plants, gusts of wind at the wind turbines, smog over dirty districts and the street
 * lamps and lit houses at night.
 */
export class CityEffects {
    group = new THREE.Group();
    emitters = [];
    gusts = [];
    turbines = [];
    night = 0;
    windAngle = 0.6;
    windStrength = 0.6;

    /**
     * @param {import("./terrain.js").Terrain} terrain
     * @param {import("./particles.js").Particles} particles
     */
    constructor(terrain, particles) {
        this.terrain = terrain;
        this.particles = particles;
        this.smogData = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);
        this.smogTexture = new THREE.DataTexture(this.smogData, GRID_SIZE, GRID_SIZE);
        this.smogTexture.magFilter = THREE.LinearFilter;
        this.smogTexture.minFilter = THREE.LinearFilter;
        this.smogLayers = [0.5, 1.3].map((height, layer) => this.createSmogLayer(height, layer));
        this.poolMaterial = new THREE.ShaderMaterial({
            vertexShader: poolVertexShader,
            fragmentShader: poolFragmentShader,
            uniforms: {uNight: {value: 0}},
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.lampOff = themeColor("--color-line");
        this.lampOn = themeColor("--color-bus-light");
        this.lampHeadMaterial = new THREE.MeshBasicMaterial({color: this.lampOff});
        this.postMaterial = new THREE.MeshLambertMaterial({color: themeColor("--color-line-hi")});
    }

    /**
     * Where the smoke comes out, which houses are lit, how dirty the air is. Called when the city changed.
     *
     * @param {Object} city - Objects, lines and vehicles.
     */
    update(city) {
        this.emitters = [];
        this.turbines = [];
        for (const object of city.objects) this.addEmitters(object);

        const grid = pollutionGrid(city.objects, city.lines ?? [], city.vehicles ?? []);
        grid.forEach((value, i) => {
            this.smogData[i * 4] = Math.round(value * 255);
        });
        this.smogTexture.needsUpdate = true;
        const smoggy = grid.some((value) => value > 0.04);
        this.smogLayers.forEach((layer) => (layer.visible = smoggy));

        for (const old of this.group.children.filter((child) => child.userData.lights)) {
            old.geometry.dispose();
            this.group.remove(old);
        }
        this.group.add(...this.createLights(city.objects));
    }

    addEmitters(object) {
        const [w, h] = objectSize(object.type, object.rot);
        const center = new THREE.Vector3(object.x + w / 2, 0, object.y + h / 2);
        center.y = Math.max(
            ...[0, w - 1].flatMap((dx) => [0, h - 1].map((dy) => this.terrain.cellY(object.x + dx, object.y + dy))),
        );
        const at = (point) => rotated(point, object.rot).add(center);
        const level = object.level ?? 1;
        const dirt = (BUILDINGS[object.type].emissions ?? 0) / DIRTIEST;

        for (const point of CHIMNEYS[object.type]?.[level] ?? []) {
            const look = smokeLook(dirt);
            this.emitters.push({at: at(point), kind: "smoke", ...look, rate: look.rate * (0.7 + 0.3 * level)});
        }
        if (object.type === "power_plant") {
            for (const point of COOLING_TOWERS[level]) this.emitters.push({at: at(point), kind: "steam", rate: 2.5});
        }
        if (object.type === "coal_yard") {
            for (const point of COAL_HEAPS[level] ?? []) this.emitters.push({at: at(point), kind: "dust", rate: 2});
        }
        if (object.type === "hydro_plant") {
            const out = rotated([0, 0, 1], object.rot);
            for (const point of OUTFLOWS[level] ?? [])
                this.emitters.push({at: at(point), kind: "spray", out, rate: 30});
        }
        if (object.type === "wind_turbine") this.turbines.push(center);
    }

    createSmogLayer(height, layer) {
        const segments = GRID_SIZE / 2;
        const geometry = new THREE.PlaneGeometry(GRID_SIZE, GRID_SIZE, segments, segments);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(GRID_SIZE / 2, 0, GRID_SIZE / 2);
        const position = geometry.attributes.position;
        for (let i = 0; i < position.count; i++) {
            position.setY(i, this.terrain.heightAt(position.getX(i), position.getZ(i)) + height);
        }
        const material = new THREE.ShaderMaterial({
            vertexShader: smogVertexShader,
            fragmentShader: smogFragmentShader,
            uniforms: {
                uSmog: {value: this.smogTexture},
                uDrift: {value: new THREE.Vector2()},
                uLayer: {value: layer},
                uLight: {value: new THREE.Color(1, 1, 1)},
                uThin: {value: new THREE.Color(0.6, 0.56, 0.47)},
                uThick: {value: new THREE.Color(0.25, 0.22, 0.19)},
            },
            transparent: true,
            depthWrite: false,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.visible = false;
        mesh.renderOrder = 3;
        this.group.add(mesh);
        return mesh;
    }

    /**
     * Street lamps at every second road cell and the light that falls out of houses, shops and stations.
     */
    createLights(objects) {
        const lamps = [];
        const pools = [];
        const warm = themeColor("--color-bus-light").multiplyScalar(0.35);
        const homes = new THREE.Color(1, 0.62, 0.3).multiplyScalar(0.3);
        const shops = new THREE.Color(0.55, 0.75, 1).multiplyScalar(0.25);
        for (const object of objects) {
            const [w, h] = objectSize(object.type, object.rot);
            if (object.type === "road" && !isCurve(object) && (object.x + object.y) % 2 === 0) {
                if (this.terrain.isWater(object.x, object.y)) continue;
                const x = object.x + 0.1;
                const z = object.y + 0.1;
                lamps.push(new THREE.Vector3(x, this.terrain.heightAt(x, z), z));
                pools.push({x: object.x + 0.3, z: object.y + 0.3, radius: 0.9, color: warm});
            } else if (HOMES.includes(object.type)) {
                pools.push({x: object.x + w / 2, z: object.y + h / 2, radius: Math.max(w, h) * 1.3, color: homes});
            } else if (LIT.includes(BUILDINGS[object.type].category) || STATIONS.includes(object.type)) {
                pools.push({x: object.x + w / 2, z: object.y + h / 2, radius: Math.max(w, h) * 1.2, color: shops});
            }
        }
        const result = [];
        if (lamps.length > 0) {
            const post = new THREE.InstancedMesh(
                new THREE.BoxGeometry(0.035, 0.42, 0.035).translate(0, 0.21, 0),
                this.postMaterial,
                lamps.length,
            );
            const head = new THREE.InstancedMesh(
                new THREE.BoxGeometry(0.1, 0.05, 0.1).translate(0, 0.44, 0),
                this.lampHeadMaterial,
                lamps.length,
            );
            const matrix = new THREE.Matrix4();
            lamps.forEach((lamp, i) => {
                matrix.makeTranslation(lamp.x, lamp.y, lamp.z);
                post.setMatrixAt(i, matrix);
                head.setMatrixAt(i, matrix);
            });
            result.push(post, head);
        }
        if (pools.length > 0) {
            const mesh = new THREE.InstancedMesh(
                new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
                this.poolMaterial,
                pools.length,
            );
            const matrix = new THREE.Matrix4();
            pools.forEach((pool, i) => {
                const y = this.terrain.heightAt(pool.x, pool.z) + 0.05;
                matrix.makeScale(pool.radius * 2, 1, pool.radius * 2).setPosition(pool.x, y, pool.z);
                mesh.setMatrixAt(i, matrix);
                mesh.setColorAt(i, pool.color);
            });
            mesh.renderOrder = 1;
            result.push(mesh);
        }
        for (const mesh of result) mesh.userData.lights = true;
        return result;
    }

    /**
     * 0 by day, 1 in the middle of the night.
     */
    setNight(night, light) {
        this.night = night;
        this.poolMaterial.uniforms.uNight.value = night;
        this.lampHeadMaterial.color.copy(this.lampOff).lerp(this.lampOn, night);
        for (const layer of this.smogLayers) layer.material.uniforms.uLight.value.copy(light);
    }

    animate(dt, time) {
        // the wind turns slowly and blows in gusts
        this.windAngle += dt * 0.02 * Math.sin(time * 0.05);
        this.windStrength =
            0.45 + 0.3 * Math.sin(time * 0.11) * Math.sin(time * 0.37 + 1) + 0.25 * Math.sin(time * 0.05);
        const wind = new THREE.Vector3(Math.cos(this.windAngle), 0, Math.sin(this.windAngle)).multiplyScalar(
            this.windStrength,
        );
        // the smoke is carried a bit faster than the gusts are drawn, so a plume leans with the wind
        this.particles.wind.copy(wind).multiplyScalar(1.3);
        for (const layer of this.smogLayers)
            layer.material.uniforms.uDrift.value.addScaledVector(new THREE.Vector2(wind.x, wind.z), dt * 0.05);

        for (const emitter of this.emitters) {
            emitter.carry = (emitter.carry ?? Math.random()) + emitter.rate * dt;
            for (; emitter.carry >= 1; emitter.carry--) this.emitFrom(emitter);
        }
        this.animateGusts(dt, wind);
    }

    emitFrom(emitter) {
        const p = this.particles;
        const jitter = () => (Math.random() - 0.5) * 0.08;
        const at = emitter.at.clone().add(new THREE.Vector3(jitter(), 0, jitter()));
        if (emitter.kind === "smoke") {
            const size = 0.25 + Math.random() * 0.15;
            p.emit(at, {color: emitter.color, alpha: emitter.alpha, life: 6, size, grow: size * 3, vy: 0.3, windy: 1});
        } else if (emitter.kind === "steam") {
            const size = 0.4 + Math.random() * 0.2;
            p.emit(at, {color: STEAM, alpha: 0.7, life: 3.5, size, grow: size * 2.5, vy: 0.3, windy: 0.8});
        } else if (emitter.kind === "dust") {
            p.emit(at, {color: DUST, alpha: 0.5, life: 2, size: 0.15, grow: 0.5, vy: 0.15, windy: 0.8});
        } else {
            // water shoots out, falls back and foams on the water in front of the plant
            const speed = 1.2 + Math.random() * 0.8;
            p.emit(at, {
                color: Math.random() < 0.5 ? SPRAY : FOAM,
                life: 0.8,
                size: 0.14,
                grow: 0.22,
                vx: emitter.out.x * speed + jitter() * 4,
                vy: 1.2 + Math.random() * 0.6,
                vz: emitter.out.z * speed + jitter() * 4,
                gravity: 5,
            });
            if (Math.random() < 0.25) {
                const foam = at.clone().addScaledVector(emitter.out, 0.6 + Math.random() * 0.5);
                foam.y = this.terrain.heightAt(foam.x, foam.z) + 0.04;
                const drift = 0.4 + Math.random() * 0.3;
                p.emit(foam, {
                    color: FOAM,
                    life: 3,
                    size: 0.15,
                    grow: 0.35,
                    vx: emitter.out.x * drift + jitter() * 3,
                    vz: emitter.out.z * drift + jitter() * 3,
                });
            }
            if (Math.random() < 0.15) {
                const mist = at.clone().addScaledVector(emitter.out, 0.5);
                p.emit(mist, {color: STEAM, alpha: 0.4, life: 1.8, size: 0.25, grow: 0.7, vy: 0.25, windy: 0.4});
            }
        }
    }

    /**
     * Gusts are drawn as short dotted lines that blow past the wind turbines.
     */
    animateGusts(dt, wind) {
        const strength = this.windStrength;
        for (const turbine of this.turbines) {
            if (Math.random() > dt * 1.2 * strength) continue;
            const side = new THREE.Vector3(-wind.z, 0, wind.x).normalize();
            const start = turbine
                .clone()
                .addScaledVector(wind.clone().normalize(), -3)
                .addScaledVector(side, (Math.random() - 0.5) * 3);
            start.y += 0.8 + Math.random() * 1.6;
            this.gusts.push({at: start, age: 0, life: 1.6, phase: Math.random() * 6});
        }
        const speed = 2 + 3 * strength;
        const direction = wind.clone().normalize();
        this.gusts = this.gusts.filter((gust) => {
            gust.age += dt;
            if (gust.age > gust.life) return false;
            gust.at.addScaledVector(direction, speed * dt);
            gust.at.y += Math.cos(gust.age * 6 + gust.phase) * dt * 0.6;
            this.particles.emit(gust.at, {color: GUST, alpha: 0.8, life: 0.45, size: 0.06});
            return true;
        });
    }
}
