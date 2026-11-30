import * as THREE from "three";
import {GRID_SIZE} from "@shared/balancing.js";
import {CameraControls} from "./camera.js";
import {themeColor} from "./theme.js";

/**
 * Renderer, camera, lights and the render loop of the game view.
 */
export class GameScene {
    scene = new THREE.Scene();
    raycaster = new THREE.Raycaster();
    pointer = new THREE.Vector2();
    clock = new THREE.Clock();
    updaters = [];
    pickables = [];

    /**
     * @param {HTMLCanvasElement} canvas
     * @param {Object} handlers
     * @param {(cell: {x: number, y: number}|null, event: PointerEvent) => void} handlers.onClick
     * @param {(cell: {x: number, y: number}|null) => void} handlers.onHover
     * @param {(event: PointerEvent) => boolean} [handlers.canPaint] - Whether dragging with the left button draws.
     * @param {(phase: string, cell: {x: number, y: number}|null, event: PointerEvent) => void} [handlers.onPaint]
     */
    constructor(canvas, {onClick, onHover, canPaint = () => false, onPaint = () => {}}) {
        this.canvas = canvas;
        this.renderer = new THREE.WebGLRenderer({canvas, antialias: true});
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        this.renderer.shadowMap.enabled = true;
        this.scene.background = themeColor("--color-bg-raised");
        this.scene.fog = new THREE.Fog(this.scene.background, 90, 180);

        this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 400);
        this.controls = new CameraControls(this.camera, canvas, (e) => onClick(this.cellAt(e), e), {
            canPaint: (e) => canPaint(e),
            onPaint: (phase, e) => onPaint(phase, this.cellAt(e), e),
        });
        this.controls.target.set(GRID_SIZE / 2, 0, GRID_SIZE / 2);

        const sun = new THREE.DirectionalLight(themeColor("--color-ink"), 2.2);
        this.sun = sun;
        sun.position.set(40, 80, 20);
        sun.target.position.set(GRID_SIZE / 2, 0, GRID_SIZE / 2);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        Object.assign(sun.shadow.camera, {left: -50, right: 50, top: 50, bottom: -50, far: 200});
        this.scene.add(sun, sun.target);
        this.hemisphere = new THREE.HemisphereLight(themeColor("--color-ink"), themeColor("--color-line"), 1.2);
        this.scene.add(this.hemisphere);

        canvas.addEventListener("pointermove", (e) => {
            if (e.pointerType === "mouse") onHover(this.cellAt(e));
        });

        new ResizeObserver(() => this.resize()).observe(canvas);
        this.resize();
        this.renderer.setAnimationLoop(() => this.frame());
    }

    resize() {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        if (width === 0 || height === 0) return;
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
    }

    /**
     * Sun and sky for the time of day (see daylight.js). At night a weak blue light from above stays.
     */
    setDaylight({light, elevation, azimuth, color}) {
        const center = GRID_SIZE / 2;
        const height = 20 + Math.max(elevation, 0.3) * 70;
        this.sun.position.set(center + Math.cos(azimuth) * 60, height, center + 25);
        this.sun.intensity = 0.4 + 1.8 * light;
        this.sun.color.copy(color);
        this.hemisphere.intensity = 0.55 + 0.65 * light;
        this.hemisphere.color.copy(color);
    }

    /**
     * Returns the grid cell under the pointer or null if the pointer is not over the terrain.
     */
    cellAt(event) {
        const rect = this.canvas.getBoundingClientRect();
        this.pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
        if (hit == null) return null;
        const x = Math.floor(hit.point.x);
        const y = Math.floor(hit.point.z);
        if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) return null;
        return {x, y};
    }

    /**
     * Registers a function that is called every frame with (dt, time).
     */
    onUpdate(fn) {
        this.updaters.push(fn);
    }

    frame() {
        const dt = Math.min(this.clock.getDelta(), 0.1);
        const time = this.clock.elapsedTime;
        this.controls.update(dt);
        for (const fn of this.updaters) fn(dt, time);
        this.renderer.render(this.scene, this.camera);
    }
}
