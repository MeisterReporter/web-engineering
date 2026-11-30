import * as THREE from "three";
import {buildVehicle} from "./vehiclemodel.js";
import {themeColor} from "./theme.js";

const WIDTH = 240;
const HEIGHT = 140;

/**
 * Renders vehicles into small images for the market, the tenders and the color dialog.
 * One renderer for all of them, the images are cached.
 */
export class VehiclePreview {
    cache = new Map();

    constructor() {
        this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, preserveDrawingBuffer: true});
        this.renderer.setSize(WIDTH, HEIGHT);
        this.scene = new THREE.Scene();
        this.scene.add(new THREE.HemisphereLight(themeColor("--color-ink"), themeColor("--color-line"), 2));
        const sun = new THREE.DirectionalLight(themeColor("--color-ink"), 2);
        sun.position.set(3, 5, 2);
        this.scene.add(sun);
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
        this.group = new THREE.Group();
        this.scene.add(this.group);
    }

    /**
     * @param {{design: Object, cars: number, colors: string[], show_logo: boolean}} vehicle
     * @param {string|null} logo
     * @returns {string} Data url of a png.
     */
    image(vehicle, logo = null) {
        const cars = vehicle.design.type === "train" ? 2 : 1;
        const key = JSON.stringify([
            vehicle.design.layout,
            vehicle.design.type,
            vehicle.colors,
            vehicle.show_logo,
            logo,
        ]);
        if (this.cache.has(key)) return this.cache.get(key);

        this.group.clear();
        const units = buildVehicle({...vehicle, cars}, logo);
        let z = 0;
        for (const unit of units) {
            unit.position.z = z;
            z += unit.userData.length;
            this.group.add(unit);
        }
        const box = new THREE.Box3().setFromObject(this.group);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3()).length();
        this.camera.left = -size * 0.55;
        this.camera.right = size * 0.55;
        this.camera.top = (size * 0.55 * HEIGHT) / WIDTH;
        this.camera.bottom = (-size * 0.55 * HEIGHT) / WIDTH;
        this.camera.updateProjectionMatrix();
        this.camera.position.copy(center).add(new THREE.Vector3(size, size * 0.6, -size * 0.8));
        this.camera.lookAt(center);
        this.renderer.render(this.scene, this.camera);
        const url = this.renderer.domElement.toDataURL("image/png");
        this.cache.set(key, url);
        return url;
    }
}
