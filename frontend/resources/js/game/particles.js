import * as THREE from "three";

const MAX_PARTICLES = 4000;

const vertexShader = /* glsl */ `
    attribute vec4 tint;
    attribute float size;
    uniform float uScale;
    varying vec4 vTint;

    void main() {
        vTint = tint;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * uScale / -view.z;
        gl_Position = projectionMatrix * view;
    }
`;

const fragmentShader = /* glsl */ `
    uniform vec3 uLight;
    varying vec4 vTint;

    void main() {
        // a few steps of transparency like a pixel palette, not a smooth fade
        float alpha = floor(vTint.a * 4.0 + 0.5) / 4.0;
        if (alpha <= 0.0) discard;
        gl_FragColor = vec4(vTint.rgb * uLight, alpha);
        #include <colorspace_fragment>
    }
`;

/**
 * Square pixel particles for smoke, steam, spray and wind. Every particle flies with its own speed, rises
 * or falls, grows and fades out. When all are in use, the oldest is taken.
 */
export class Particles {
    next = 0;
    wind = new THREE.Vector3();

    constructor() {
        this.position = new Float32Array(MAX_PARTICLES * 3);
        this.tint = new Float32Array(MAX_PARTICLES * 4);
        this.size = new Float32Array(MAX_PARTICLES);
        this.velocity = new Float32Array(MAX_PARTICLES * 3);
        // age, life, start size, end size, start alpha, gravity, how much the wind takes it
        this.state = new Float32Array(MAX_PARTICLES * 7);

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
        geometry.setAttribute("tint", new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
        geometry.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
        this.material = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms: {uScale: {value: 800}, uLight: {value: new THREE.Color(1, 1, 1)}},
            transparent: true,
            depthWrite: false,
        });
        this.points = new THREE.Points(geometry, this.material);
        // the particles are everywhere on the map, and they come after the water, which is see-through too
        this.points.frustumCulled = false;
        this.points.renderOrder = 2;
    }

    /**
     * @param {THREE.Vector3|{x: number, y: number, z: number}} at
     * @param {Object} options
     * @param {THREE.Color} options.color
     * @param {number} [options.alpha]
     * @param {number} [options.life] - Seconds.
     * @param {number} [options.size] - Size at the start in world units.
     * @param {number} [options.grow] - Size at the end.
     * @param {number} [options.vx]
     * @param {number} [options.vy]
     * @param {number} [options.vz]
     * @param {number} [options.gravity] - Negative lets it rise faster and faster.
     * @param {number} [options.windy] - 0 .. 1, how much the wind carries it away.
     */
    emit(at, {color, alpha = 1, life = 2, size = 0.2, grow = size, vx = 0, vy = 0, vz = 0, gravity = 0, windy = 0}) {
        const i = this.next;
        this.next = (this.next + 1) % MAX_PARTICLES;
        this.position.set([at.x, at.y, at.z], i * 3);
        this.velocity.set([vx, vy, vz], i * 3);
        this.tint.set([color.r, color.g, color.b, alpha], i * 4);
        this.size[i] = size;
        this.state.set([0, life, size, grow, alpha, gravity, windy], i * 7);
    }

    update(dt, camera, height) {
        this.material.uniforms.uScale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
        const {position, velocity, state, tint, size, wind} = this;
        for (let i = 0; i < MAX_PARTICLES; i++) {
            const s = i * 7;
            if (state[s + 1] === 0) continue;
            const age = (state[s] += dt);
            const t = age / state[s + 1];
            if (t >= 1) {
                state[s + 1] = 0;
                size[i] = 0;
                continue;
            }
            const p = i * 3;
            velocity[p + 1] -= state[s + 5] * dt;
            const windy = state[s + 6];
            position[p] += (velocity[p] + wind.x * windy) * dt;
            position[p + 1] += velocity[p + 1] * dt;
            position[p + 2] += (velocity[p + 2] + wind.z * windy) * dt;
            size[i] = state[s + 2] + (state[s + 3] - state[s + 2]) * t;
            // fades out over the last two thirds of its life
            tint[i * 4 + 3] = state[s + 4] * Math.min(1, (1 - t) * 1.5);
        }
        const attributes = this.points.geometry.attributes;
        attributes.position.needsUpdate = true;
        attributes.tint.needsUpdate = true;
        attributes.size.needsUpdate = true;
    }

    setLight(color) {
        this.material.uniforms.uLight.value.copy(color);
    }
}
