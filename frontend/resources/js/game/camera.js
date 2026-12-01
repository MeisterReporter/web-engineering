import * as THREE from "three";

const PITCH = THREE.MathUtils.degToRad(55);
// close enough to see the people in the streets
const MIN_DISTANCE = 6;
const MAX_DISTANCE = 90;
const PAN_SPEED = 30;
const ROTATE_DURATION = 250;
// Below this the pointer movement still counts as a click
const DRAG_THRESHOLD = 6;
// Two finger twist (in degrees) that triggers a 90° rotation
const TWIST_THRESHOLD = 35;

/**
 * Camera like in most city builders: looks down at a target point, can be moved, zoomed
 * and rotated in 90° steps. Works with mouse + keyboard and touch.
 */
export class CameraControls {
    target = new THREE.Vector3();
    distance = 70;
    yaw = Math.PI / 4;
    targetYaw = Math.PI / 4;
    keys = new Set();
    pointers = new Map();
    dragged = false;
    pinch = null;
    rotateStart = null;
    bounds = 64;
    painting = false;

    /**
     * @param {THREE.PerspectiveCamera} camera
     * @param {HTMLElement} element - Element that receives the pointer events (the canvas).
     * @param {(event: PointerEvent) => void} onClick - Called for a pointer up without dragging.
     * @param {Object} [paint] - Dragging with the left button can draw instead of moving the map.
     * @param {(event: PointerEvent) => boolean} paint.canPaint - Whether this press draws.
     * @param {(phase: "start"|"move"|"end", event: PointerEvent) => void} paint.onPaint
     */
    constructor(camera, element, onClick, paint = null) {
        this.camera = camera;
        this.element = element;
        this.onClick = onClick;
        this.paint = paint;

        element.addEventListener("pointerdown", (e) => this.pointerDown(e));
        element.addEventListener("pointermove", (e) => this.pointerMove(e));
        element.addEventListener("pointerup", (e) => this.pointerUp(e));
        element.addEventListener("pointercancel", (e) => this.pointers.delete(e.pointerId));
        element.addEventListener("wheel", (e) => {
            e.preventDefault();
            this.zoom(e.deltaY > 0 ? 1.1 : 0.9);
        });
        element.addEventListener("contextmenu", (e) => e.preventDefault());

        addEventListener("keydown", (e) => {
            if (e.target instanceof HTMLInputElement) return;
            const key = e.key.toLowerCase();
            if (key === "q") this.rotate(-1);
            else if (key === "e") this.rotate(1);
            else this.keys.add(key);
        });
        addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
        addEventListener("blur", () => this.keys.clear());
    }

    zoom(factor) {
        this.distance = THREE.MathUtils.clamp(this.distance * factor, MIN_DISTANCE, MAX_DISTANCE);
    }

    rotate(direction) {
        this.targetYaw += (direction * Math.PI) / 2;
        this.rotateFrom = this.yaw;
        this.rotateAt = performance.now();
    }

    pan(dx, dy) {
        // dx/dy are in screen direction, so they have to be turned by the current yaw
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        this.target.x += dx * cos + dy * sin;
        this.target.z += -dx * sin + dy * cos;
        this.target.x = THREE.MathUtils.clamp(this.target.x, 0, this.bounds);
        this.target.z = THREE.MathUtils.clamp(this.target.z, 0, this.bounds);
    }

    pointerDown(e) {
        this.element.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, {
            x: e.clientX,
            y: e.clientY,
            startX: e.clientX,
            startY: e.clientY,
            button: e.button,
        });
        this.dragged = false;
        this.painting = this.pointers.size === 1 && e.button === 0 && (this.paint?.canPaint(e) ?? false);
        if (this.painting) this.paint.onPaint("start", e);
        if (this.pointers.size === 2) {
            const [a, b] = [...this.pointers.values()];
            this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
            this.rotateStart = Math.atan2(b.y - a.y, b.x - a.x);
        }
    }

    pointerMove(e) {
        const pointer = this.pointers.get(e.pointerId);
        if (pointer == null) return;
        const dx = e.clientX - pointer.x;
        const dy = e.clientY - pointer.y;
        pointer.x = e.clientX;
        pointer.y = e.clientY;

        if (Math.hypot(e.clientX - pointer.startX, e.clientY - pointer.startY) > DRAG_THRESHOLD) {
            this.dragged = true;
        }

        if (this.painting) {
            this.paint.onPaint("move", e);
        } else if (this.pointers.size === 1 && this.dragged) {
            const scale = this.distance / this.element.clientHeight;
            this.pan(-dx * scale, -dy * scale);
        } else if (this.pointers.size === 2) {
            const [a, b] = [...this.pointers.values()];
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            if (this.pinch > 0) this.zoom(this.pinch / distance);
            this.pinch = distance;

            const angle = Math.atan2(b.y - a.y, b.x - a.x);
            const twist = THREE.MathUtils.radToDeg(angle - this.rotateStart);
            if (Math.abs(twist) > TWIST_THRESHOLD) {
                this.rotate(twist > 0 ? -1 : 1);
                this.rotateStart = angle;
            }
        }
    }

    pointerUp(e) {
        const wasSingle = this.pointers.size === 1;
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.pinch = null;
        if (this.painting) {
            this.painting = false;
            this.paint.onPaint("end", e);
            return;
        }
        // only the left button (or a finger) clicks, the others just move the map
        if (wasSingle && !this.dragged && e.button === 0) {
            this.onClick(e);
        }
    }

    /**
     * Moves the camera, has to be called every frame.
     *
     * @param {number} dt - Seconds since the last frame.
     */
    update(dt) {
        const speed = PAN_SPEED * dt * (this.distance / 50);
        if (this.keys.has("w") || this.keys.has("arrowup")) this.pan(0, -speed);
        if (this.keys.has("s") || this.keys.has("arrowdown")) this.pan(0, speed);
        if (this.keys.has("a") || this.keys.has("arrowleft")) this.pan(-speed, 0);
        if (this.keys.has("d") || this.keys.has("arrowright")) this.pan(speed, 0);

        if (this.yaw !== this.targetYaw) {
            const t = Math.min((performance.now() - this.rotateAt) / ROTATE_DURATION, 1);
            this.yaw = this.rotateFrom + (this.targetYaw - this.rotateFrom) * t;
            if (t >= 1) this.yaw = this.targetYaw;
        }

        const horizontal = Math.cos(PITCH) * this.distance;
        this.camera.position.set(
            this.target.x + Math.sin(this.yaw) * horizontal,
            this.target.y + Math.sin(PITCH) * this.distance,
            this.target.z + Math.cos(this.yaw) * horizontal,
        );
        this.camera.lookAt(this.target);
    }
}
