import * as THREE from "three";
import {assembleVehicle} from "@shared/vehicles.js";
import {model} from "./models.js";
import {themeColor} from "./theme.js";

const EDGE_ANGLE = 20;
const MIN_PITCH = 0.1;
const MAX_PITCH = 1.4;
// Below this the pointer movement still counts as a click
const DRAG_THRESHOLD = 5;

/**
 * 3D view of a vehicle in blueprint style: only the edges of the parts, on a grid. Parts can be clicked
 * (onSelect gets their role and index), dragging turns the view, the wheel zooms.
 */
export class Blueprint {
    yaw = -0.7;
    pitch = 0.45;
    // 1 = the whole vehicle fits into the view
    zoom = 1;
    radius = 1;
    selected = null;
    hovered = null;
    pickables = [];

    /**
     * @param {HTMLCanvasElement} canvas
     * @param {(part: {role: string, index?: number}|null) => void} onSelect
     */
    constructor(canvas, onSelect) {
        this.canvas = canvas;
        this.onSelect = onSelect;
        this.renderer = new THREE.WebGLRenderer({canvas, antialias: true});
        this.scene = new THREE.Scene();
        this.scene.background = themeColor("--color-blueprint");
        this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
        this.colors = {
            line: themeColor("--color-blueprint-line"),
            active: themeColor("--color-blueprint-active"),
            hover: themeColor("--color-blueprint-hover"),
            signature: themeColor("--color-blueprint-signature"),
        };
        this.vehicle = new THREE.Group();
        this.scene.add(this.vehicle);
        const grid = new THREE.GridHelper(
            6,
            60,
            themeColor("--color-blueprint-grid"),
            themeColor("--color-blueprint-grid"),
        );
        this.scene.add(grid);

        this.raycaster = new THREE.Raycaster();
        let start = null;
        canvas.addEventListener("pointerdown", (e) => {
            start = {x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, dragged: false};
            canvas.setPointerCapture(e.pointerId);
        });
        canvas.addEventListener("pointermove", (e) => {
            if (start == null) {
                this.hover(this.partAt(e));
                return;
            }
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            if (Math.hypot(dx, dy) > DRAG_THRESHOLD) start.dragged = true;
            if (start.dragged) {
                this.yaw = start.yaw - dx * 0.01;
                this.pitch = THREE.MathUtils.clamp(start.pitch + dy * 0.01, MIN_PITCH, MAX_PITCH);
                this.render();
            }
        });
        canvas.addEventListener("pointerup", (e) => {
            if (start != null && !start.dragged && !this.readOnly) {
                const part = this.partAt(e);
                this.select(part);
                this.onSelect(part);
            }
            start = null;
        });
        canvas.addEventListener("wheel", (e) => {
            e.preventDefault();
            this.zoom = THREE.MathUtils.clamp(this.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.3, 3);
            this.render();
        });
        new ResizeObserver(() => this.render()).observe(canvas);
    }

    /**
     * Shows a vehicle. Signature parts of the manufacturer are drawn in their own color.
     *
     * @param {Object} design - type, layout and optional manufacturer.
     * @param {boolean} readOnly - Offers can be looked at, but not changed.
     */
    show(design, readOnly = false) {
        this.readOnly = readOnly;
        this.vehicle.clear();
        this.pickables = [];
        const units = assembleVehicle(design, 2);
        let offset = 0;
        for (const unit of units) {
            for (const part of unit.parts) {
                const group = this.partGroup(part);
                group.position.z += offset;
                this.vehicle.add(group);
            }
            offset += unit.length;
        }
        // center the vehicle on the grid
        const box = new THREE.Box3().setFromObject(this.vehicle);
        const center = box.getCenter(new THREE.Vector3());
        this.vehicle.position.x -= center.x;
        this.vehicle.position.z -= center.z;
        this.target = new THREE.Vector3(0, center.y - box.min.y, 0);
        this.radius = box.getSize(new THREE.Vector3()).length() / 2;
        if (this.selected != null) this.select(this.selected);
        this.render();
    }

    partGroup(part) {
        const source = model(part.name);
        const group = new THREE.Group();
        group.position.set(part.x, part.z, -part.y);
        group.rotation.y = part.rot;
        group.userData = {role: part.role, index: part.index};
        const color = part.role === "signature" ? this.colors.signature : this.colors.line;
        source.updateMatrixWorld(true);
        source.traverse((child) => {
            if (!child.isMesh) return;
            const edges = new THREE.LineSegments(
                new THREE.EdgesGeometry(child.geometry, EDGE_ANGLE),
                new THREE.LineBasicMaterial({color}),
            );
            edges.applyMatrix4(child.matrixWorld);
            // invisible surface, only for clicking
            const fill = new THREE.Mesh(
                child.geometry,
                new THREE.MeshBasicMaterial({color, transparent: true, opacity: 0.08, depthWrite: false}),
            );
            fill.applyMatrix4(child.matrixWorld);
            fill.userData.part = group;
            group.add(edges, fill);
            this.pickables.push(fill);
        });
        return group;
    }

    partAt(event) {
        const rect = this.canvas.getBoundingClientRect();
        const pointer = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(pointer, this.camera);
        const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
        if (hit == null) return null;
        const {role, index} = hit.object.userData.part.userData;
        return role === "signature" ? null : {role, index};
    }

    matches(group, part) {
        return part != null && group.userData.role === part.role && group.userData.index === part.index;
    }

    paint() {
        for (const group of this.vehicle.children) {
            let color = group.userData.role === "signature" ? this.colors.signature : this.colors.line;
            // offers can't be changed, so nothing is marked there
            if (!this.readOnly && this.matches(group, this.hovered)) color = this.colors.hover;
            if (!this.readOnly && this.matches(group, this.selected)) color = this.colors.active;
            group.traverse((child) => {
                if (child.isLineSegments) child.material.color = color;
            });
        }
    }

    select(part) {
        this.selected = part;
        this.paint();
        this.render();
    }

    hover(part) {
        if (part?.role === this.hovered?.role && part?.index === this.hovered?.index) return;
        this.hovered = part;
        this.canvas.style.cursor = part == null || this.readOnly ? "grab" : "pointer";
        this.paint();
        this.render();
    }

    render() {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        if (width === 0 || height === 0 || this.target == null) return;
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        // the smaller of both angles decides, so long vehicles also fit into a narrow view
        const half = THREE.MathUtils.degToRad(this.camera.fov / 2);
        const fit = Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect));
        const distance = (this.radius / Math.sin(fit)) * this.zoom;
        const horizontal = Math.cos(this.pitch) * distance;
        this.camera.position.set(
            this.target.x + Math.sin(this.yaw) * horizontal,
            this.target.y + Math.sin(this.pitch) * distance,
            this.target.z + Math.cos(this.yaw) * horizontal,
        );
        this.camera.lookAt(this.target);
        this.renderer.render(this.scene, this.camera);
    }
}
