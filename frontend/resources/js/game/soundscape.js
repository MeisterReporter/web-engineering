import {BUILDINGS, DRIVES, VEHICLES} from "@shared/balancing.js";
import {designDrive} from "@shared/vehicles.js";
import {sound} from "./sound.js";

// how far around the middle of the view the surroundings and the vehicles are heard, in cells
const HEARING = 14;
// how much green a park brings to the sound around it
const PARK_GREEN = {park_small: 2, park: 4, park_large: 8};
// seconds between two looks at what is around the camera (water, houses), the vehicles are every frame
const LOOK_SECONDS = 0.5;
// the camera this far away hears the city from above: more wind, less of the streets
const FAR = 90;
const NEAR = 18;
const STORMS = ["storm", "snow_chaos"];
// seconds between two thunders in a storm, and between two horns near the camera
const THUNDER = [12, 35];
const HORN = [25, 60];
// the milestones that get a jingle: lines and vehicles of the company
const LINE_STEPS = [1, 5, 10, 20];
const VEHICLE_STEPS = [10, 25, 50, 100];

const between = ([min, max]) => min + Math.random() * (max - min);
const clamp = (value) => Math.min(Math.max(value, 0), 1);

/**
 * The loops around the camera: wind, sea, birds, night, rain, the city and the engines of the vehicles
 * near the middle of the view. Their volumes follow the camera, the time of day and the weather.
 */
export class Soundscape {
    loops = null;
    look = 0;
    thunder = between(THUNDER);
    horn = between(HORN);
    around = {water: 0, houses: 0, green: 0};

    start() {
        if (this.loops != null || sound.context == null) return;
        this.loops = {};
        for (const name of ["amb_wind", "amb_sea", "amb_birds", "amb_night", "amb_rain", "amb_city"]) {
            this.loops[name] = sound.loop(name);
        }
        for (const name of ["engine_diesel", "engine_electric", "engine_train", "engine_plane"]) {
            this.loops[name] = sound.loop(name);
        }
    }

    /** Everything quiet, e.g. on the title screen. */
    silence() {
        if (this.loops == null) return;
        for (const loop of Object.values(this.loops)) loop.setVolume(0);
    }

    /**
     * @param {number} dt
     * @param {Object} state
     * @param {{x: number, z: number}} state.target - Middle of the view.
     * @param {number} state.distance - Of the camera to it.
     * @param {number} state.night - 0 by day, 1 at night.
     * @param {number} state.wind - 0..1
     * @param {Object} state.city
     * @param {import("./terrain.js").Terrain} state.terrain
     * @param {{type: string, design: Object, unit: THREE.Object3D}[]} state.vehicles - The vehicles on the way.
     */
    update(dt, {target, distance, night, wind, city, terrain, vehicles}) {
        this.start();
        if (this.loops == null || city == null) return;
        this.look -= dt;
        if (this.look <= 0) {
            this.look = LOOK_SECONDS;
            this.around = this.lookAround(target, city, terrain);
        }
        const far = clamp((distance - NEAR) / (FAR - NEAR));
        const close = 1 - far;
        const storm = (city.events ?? []).some(
            (e) => STORMS.includes(e.kind) && e.starts_at <= Date.now() && Date.now() < e.ends_at,
        );
        const {water, houses, green} = this.around;
        this.loops.amb_wind.setVolume(0.15 + 0.35 * far + 0.3 * wind + (storm ? 0.3 : 0));
        this.loops.amb_sea.setVolume(0.8 * water * (0.5 + 0.5 * close));
        this.loops.amb_birds.setVolume(0.5 * (1 - night) * green * (storm ? 0 : 1));
        this.loops.amb_night.setVolume(0.45 * clamp((night - 0.3) / 0.5) * (storm ? 0 : 1));
        this.loops.amb_rain.setVolume(storm ? 0.7 : 0);
        this.loops.amb_city.setVolume(0.5 * houses * (0.4 + 0.6 * close));

        if (storm) {
            this.thunder -= dt;
            if (this.thunder <= 0) {
                this.thunder = between(THUNDER);
                sound.play("storm_thunder", {channel: "surroundings", volume: 0.8});
            }
        }
        this.engines(dt, target, close, vehicles);
    }

    /** Share of water, houses and green around the middle of the view. */
    lookAround(target, city, terrain) {
        let water = 0;
        let cells = 0;
        const step = 2;
        for (let dy = -HEARING; dy <= HEARING; dy += step) {
            for (let dx = -HEARING; dx <= HEARING; dx += step) {
                if (dx * dx + dy * dy > HEARING * HEARING) continue;
                cells++;
                if (terrain?.isWater(Math.round(target.x + dx), Math.round(target.z + dy))) water++;
            }
        }
        let houses = 0;
        let parks = 0;
        for (const object of city.objects) {
            const d = Math.hypot(object.x - target.x, object.y - target.z);
            if (d > HEARING) continue;
            const category = BUILDINGS[object.type].category;
            if (category === "city") houses++;
            parks += PARK_GREEN[object.type] ?? 0;
        }
        const share = clamp(water / Math.max(cells, 1) / 0.5);
        const built = clamp(houses / 40);
        return {water: share, houses: built, green: clamp((1 - built) * (1 - share) + parks / 10)};
    }

    /**
     * One loop per kind of engine, as loud as the vehicles of that kind near the middle of the view, and now
     * and then a horn of the nearest one.
     */
    engines(dt, target, close, vehicles) {
        const level = {engine_diesel: 0, engine_electric: 0, engine_train: 0, engine_plane: 0};
        let nearest = null;
        for (const {type, design, unit} of vehicles) {
            if (!unit.visible) continue;
            const d = Math.hypot(unit.position.x - target.x, unit.position.z - target.z);
            const near = clamp(1 - d / HEARING) ** 2;
            if (near <= 0) continue;
            if (type === "plane") {
                level.engine_plane += near;
                continue;
            }
            const drive = design != null ? designDrive(design) : VEHICLES[type].defaultDrive;
            const electric = DRIVES[type][drive]?.energy === "power";
            level[electric ? "engine_electric" : "engine_diesel"] += near;
            if (type === "train") level.engine_train += near;
            if (nearest == null || near > nearest.near) nearest = {near, type};
        }
        for (const [name, value] of Object.entries(level)) {
            this.loops[name].setVolume(0.6 * clamp(value) * (0.3 + 0.7 * close));
        }
        this.horn -= dt;
        if (this.horn <= 0) {
            this.horn = between(HORN);
            if (nearest != null && nearest.near > 0.3) {
                sound.play(nearest.type === "train" ? "horn_train" : "horn_bus", {volume: 0.5 * nearest.near});
            }
        }
    }
}

/**
 * Jingles and sounds for what changes in the company: a new level or year, milestones of lines and vehicles,
 * tasks that were done or missed, research that is finished and vehicles that arrived.
 */
export class Cues {
    before = null;

    /**
     * Has to be called after every change of the city, it compares with the last time.
     */
    watch(city, stats) {
        const now = {
            level: stats.level,
            year: city.year,
            lines: city.lines.length,
            vehicles: city.vehicles.length,
            types: new Set(city.lines.map((l) => l.type)),
            quests: new Map((city.events ?? []).filter((e) => e.quest != null).map((e) => [e.id, e.quest.state])),
            orders: city.orders?.length ?? 0,
            research: (city.lab?.research ?? []).filter((r) => r.ready_at <= Date.now()).length,
        };
        const before = this.before;
        this.before = now;
        // the first look after loading only remembers
        if (before == null) return;
        const passed = (steps, from, to) => steps.some((step) => from < step && to >= step);
        if (now.level > before.level) {
            sound.play("jingle_levelup");
        } else if (now.year > before.year) {
            sound.play("jingle_newyear");
        } else if (
            passed(LINE_STEPS, before.lines, now.lines) ||
            passed(VEHICLE_STEPS, before.vehicles, now.vehicles) ||
            [...now.types].some((type) => !before.types.has(type))
        ) {
            sound.play("jingle_milestone");
        } else if (now.research > before.research) {
            sound.play("jingle_research");
        }
        for (const [id, state] of now.quests) {
            const was = before.quests.get(id);
            if (was === "open" && state === "done") sound.play("quest_done");
            if (was === "open" && state === "failed") sound.play("quest_failed");
        }
        if (now.orders < before.orders && now.vehicles > before.vehicles) sound.play("ui_coin");
    }
}
