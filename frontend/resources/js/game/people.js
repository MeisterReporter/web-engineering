import * as THREE from "three";
import {BUILDINGS, GRID_SIZE} from "@shared/balancing.js";
import {accessibleBuildings} from "@shared/access.js";
import {footprint, objectSize} from "@shared/grid.js";
import {createRandom} from "@shared/random.js";
import {LOOKS} from "@shared/staff.js";
import {curveGeometry, isCurve} from "@shared/tracks.js";
import {dayMinute} from "./daylight.js";
import {groundLightChunk, groundLightUniforms} from "./groundlight.js";
import {drawWalkers, WALKER} from "./portrait.js";

// The people of the city: small sprites made with the same parts as the staff. They walk on the sidewalks
// from house to work, to the shops and back, wait at the stops, get on the buses and trains and off again.
// Inside the vehicles their heads are seen in the windows. Nothing of this counts for the economy, it shows
// what the numbers mean.

// different looks in the city
const LOOK_COUNT = 40;
// size in cells: about half as tall as a bus
const HEIGHT = 0.19;
const WIDTH = (HEIGHT * WALKER.width) / WALKER.height;
// cells per second and steps per second
const SPEED = 0.3;
const STEPS = 5;
// where the sidewalk is, from the middle of the road, and the top of the road
const SIDEWALK = 0.36;
const PATH_SIDE = 0.08;
const ROAD_TOP = 0.05;
// the platform of a bus stop is higher than the road
const PLATFORM_TOP = 0.1;
// people at once: at most, and per house or work place
const MAX_PEOPLE = 160;
const PER_PLACE = 2;
// new people per second when there are too few
const SPAWN_RATE = 6;
// at most this many wait at one stop, more don't fit
const MAX_WAITING = 8;
// people per second who come to a stop from somewhere that isn't seen, at the busiest time
const ARRIVALS = 0.08;
// share of the people on board that get off at a stop
const ALIGHT = [0.2, 0.5];
// heads in the windows: quad size and how high they are, per vehicle type (the seats along the vehicle and
// its width come from vehiclemodel.js)
const HEAD_SIZE = 0.085;
const SEAT_HEIGHT = {bus: 0.15, train: 0.15, plane: 0.1};
// the windows of planes are smaller
const HEAD_SCALE = {plane: 0.6};
// the floor of the platforms of the stations above their ground
const STATION_TOP = {train_station: 0.09, airport: 0.04};
const WINDOW_FIRST = 2;
const FRAMES = Object.fromEntries(WALKER.frames.map((name, index) => [name, index]));
// rows of the seated frame that are shown in a window: head and shoulders
const SEATED_ROWS = 12;

// how busy the streets are over the day, per hour
const ACTIVITY = [
    0.12, 0.08, 0.06, 0.06, 0.1, 0.25, 0.55, 0.9, 1, 0.8, 0.65, 0.7, 0.8, 0.75, 0.65, 0.7, 0.85, 1, 0.95, 0.75, 0.55,
    0.4, 0.28, 0.18,
];
// where people go, by the time of day: [from, to, weight]
const TRIPS = {
    morning: [
        ["home", "work", 5],
        ["home", "stop", 3],
        ["home", "shop", 1],
    ],
    day: [
        ["home", "shop", 3],
        ["work", "shop", 2],
        ["home", "leisure", 2],
        ["home", "stop", 2],
        ["shop", "home", 2],
    ],
    evening: [
        ["work", "home", 4],
        ["shop", "home", 2],
        ["work", "stop", 2],
        ["home", "leisure", 2],
    ],
    night: [
        ["leisure", "home", 3],
        ["work", "home", 1],
    ],
};
// where the people who get off go
const AFTER_RIDE = {morning: "work", day: "shop", evening: "home", night: "home"};
const KINDS = {
    home: ["residential", "house_small", "apartment", "villa", "highrise", "hotel", "hotel_budget", "hotel_luxury"],
    work: ["commercial", "industrial", "town_hall", "supermarket"],
    shop: ["supermarket", "bookstore", "hairdresser", "kiosk", "commercial"],
    leisure: ["museum", "park_small", "park", "park_large", "stadium", "cinema"],
};

const vertexShader = /* glsl */ `
    attribute vec3 aOffset;
    attribute vec2 aFrame;
    uniform vec2 uSize;
    uniform vec2 uGrid;
    varying vec2 vUv;
    varying vec2 vCell;

    void main() {
        // faces the camera like a sprite in a pixel game, the feet stay on the ground
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 world = aOffset + right * position.x * uSize.x + up * position.y * uSize.y;
        vUv = (vec2(aFrame.x, uGrid.y - 1.0 - aFrame.y) + uv) / uGrid;
        vCell = aOffset.xz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    }
`;

const headVertexShader = /* glsl */ `
    attribute float aRow;
    uniform vec2 uGrid;
    varying vec2 vUv;
    varying vec2 vCell;

    void main() {
        // only the upper rows of the seated frame
        vec2 inFrame = vec2(uv.x, 1.0 - (1.0 - uv.y) * ${SEATED_ROWS}.0 / ${WALKER.height}.0);
        vUv = (vec2(${FRAMES.seated}.0, uGrid.y - 1.0 - aRow) + inFrame) / uGrid;
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vCell = world.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

const fragmentShader = /* glsl */ `
    uniform sampler2D uAtlas;
    uniform vec3 uLight;
    uniform float uShade;
    varying vec2 vUv;
    varying vec2 vCell;
    ${groundLightChunk}

    void main() {
        vec4 color = texture2D(uAtlas, vUv);
        if (color.a < 0.5) discard;
        // the time of day, at night the lamps light them up
        gl_FragColor = vec4(color.rgb * (uLight * uShade + groundLight(vCell) * 1.5), 1.0);
        #include <colorspace_fragment>
    }
`;

function cellIndex(x, y) {
    return y * GRID_SIZE + x;
}

function pickWeighted(random, entries) {
    let roll = random() * entries.reduce((sum, entry) => sum + entry.at(-1), 0);
    return entries.find((entry) => (roll -= entry.at(-1)) < 0) ?? entries.at(-1);
}

function partOfDay(hour) {
    if (hour >= 6 && hour < 10) return "morning";
    if (hour >= 10 && hour < 16) return "day";
    if (hour >= 16 && hour < 21) return "evening";
    return "night";
}

/**
 * The people in the city and in the vehicles.
 */
export class People {
    group = new THREE.Group();
    walkers = [];
    // people on board of every vehicle
    riders = new Map();
    random = createRandom(Date.now() % 100000);
    carry = 0;

    /**
     * @param {import("./terrain.js").Terrain} terrain
     */
    constructor(terrain) {
        this.terrain = terrain;
        const lookRandom = createRandom(4711);
        const looks = Array.from({length: LOOK_COUNT}, () =>
            Object.fromEntries(Object.entries(LOOKS).map(([key, count]) => [key, Math.floor(lookRandom() * count)])),
        );
        const atlas = new THREE.CanvasTexture(drawWalkers(looks));
        atlas.magFilter = THREE.NearestFilter;
        atlas.minFilter = THREE.NearestFilter;
        atlas.generateMipmaps = false;
        atlas.colorSpace = THREE.SRGBColorSpace;
        const uniforms = {
            uAtlas: {value: atlas},
            uGrid: {value: new THREE.Vector2(WALKER.frames.length, LOOK_COUNT)},
            uLight: {value: new THREE.Color(1, 1, 1)},
            ...groundLightUniforms,
        };

        const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
        const geometry = new THREE.InstancedBufferGeometry().copy(quad);
        this.offsets = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEOPLE * 3), 3);
        this.frames = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEOPLE * 2), 2);
        this.offsets.setUsage(THREE.DynamicDrawUsage);
        this.frames.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute("aOffset", this.offsets);
        geometry.setAttribute("aFrame", this.frames);
        geometry.instanceCount = 0;
        this.material = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms: {...uniforms, uSize: {value: new THREE.Vector2(WIDTH, HEIGHT)}, uShade: {value: 1}},
        });
        this.mesh = new THREE.Mesh(geometry, this.material);
        this.mesh.frustumCulled = false;

        // the heads in the windows, flat on the sides of the vehicles and a bit darker behind the glass
        const heads = new THREE.PlaneGeometry(HEAD_SIZE, HEAD_SIZE).translate(0, HEAD_SIZE / 2, 0);
        this.rows = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEOPLE * 4), 1);
        this.rows.setUsage(THREE.DynamicDrawUsage);
        heads.setAttribute("aRow", this.rows);
        this.headMaterial = new THREE.ShaderMaterial({
            vertexShader: headVertexShader,
            fragmentShader,
            uniforms: {...uniforms, uShade: {value: 0.8}},
        });
        this.heads = new THREE.InstancedMesh(heads, this.headMaterial, MAX_PEOPLE * 4);
        this.heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.heads.frustumCulled = false;
        this.heads.count = 0;
        this.group.add(this.mesh, this.heads);
    }

    /**
     * The ways and places of the city. Called when the city changed: the people on the way stay if their way
     * still exists.
     *
     * @param {Object} city - Objects and lines.
     */
    update(city) {
        const objects = city.objects;
        this.walkable = new Uint8Array(GRID_SIZE * GRID_SIZE);
        for (const object of objects) {
            const building = BUILDINGS[object.type];
            const kind = building.track === "footpath" ? 2 : building.track === "road" ? 1 : 0;
            if (kind === 0 && object.type !== "bus_stop") continue;
            // a curve is only walked where its arc goes
            const cells = isCurve(object)
                ? curveGeometry(object).points.map((p) => ({x: Math.floor(p.x), y: Math.floor(p.y)}))
                : footprint(object.type, object.x, object.y, object.rot);
            for (const cell of cells) this.walkable[cellIndex(cell.x, cell.y)] = kind || 1;
        }

        this.places = {home: [], work: [], shop: [], leisure: []};
        this.stops = new Map();
        const served = new Set((city.lines ?? []).flatMap((line) => line.stops));
        for (const object of accessibleBuildings(objects)) {
            if (BUILDINGS[object.type].station != null) continue;
            const doors = this.doorsOf(object);
            if (doors.length === 0) continue;
            for (const [kind, types] of Object.entries(KINDS)) {
                if (types.includes(object.type)) this.places[kind].push({object, doors});
            }
        }
        // bus stops lie on the road, the people wait on the sidewalk next to it. At stations they go in and
        // wait on the platform or in front of the terminal, also at stations nobody can walk to: the
        // passengers come from places that aren't seen then.
        for (const object of objects) {
            const station = BUILDINGS[object.type].station;
            if (station == null || !served.has(object.id)) continue;
            if (object.type === "bus_stop") {
                const doors = [{cell: {x: object.x, y: object.y}, point: {x: object.x + 0.5, y: object.y + 0.5}}];
                const spots = this.busSpots(object);
                this.stops.set(object.id, {object, station, doors, waiting: [], spots, spot: spots[0]});
            } else {
                const doors = this.doorsOf(object);
                this.stops.set(object.id, {object, station, doors, waiting: [], spots: this.stationSpots(object)});
            }
        }

        const placeCount = this.places.home.length + this.places.work.length + this.places.shop.length;
        this.capacity = Math.min(MAX_PEOPLE, Math.round(placeCount * PER_PLACE));
        // people whose way is gone went home, the ones at the stops come again
        this.walkers = this.walkers.filter(
            (walker) => walker.waiting == null && walker.cells.every((i) => this.walkable[i] > 0),
        );
        if (this.walkers.length === 0) this.populate();
    }

    /**
     * The cells next to a building where people come out: walkable cells at its sides.
     */
    doorsOf(object) {
        const cells = footprint(object.type, object.x, object.y, object.rot);
        const inside = new Set(cells.map((c) => cellIndex(c.x, c.y)));
        const doors = [];
        for (const cell of cells) {
            for (const [dx, dy] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
            ]) {
                const x = cell.x + dx;
                const y = cell.y + dy;
                if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) continue;
                const index = cellIndex(x, y);
                if (inside.has(index) || this.walkable[index] === 0) continue;
                // the door is on the edge between the building and the way
                doors.push({cell: {x, y}, point: {x: cell.x + 0.5 + dx * 0.5, y: cell.y + 0.5 + dy * 0.5}});
            }
        }
        return doors;
    }

    /** Where the people wait at a bus stop: next to each other on the platform at the side of the road. */
    busSpots(object) {
        const walkable = (x, y) => x >= 0 && x < GRID_SIZE && this.walkable[cellIndex(x, y)] > 0;
        const along = walkable(object.x + 1, object.y) || walkable(object.x - 1, object.y);
        // across the road from the shelter is the other side
        const side = object.rot >= 2 ? -1 : 1;
        const ground = this.terrain.heightAt(object.x + 0.5, object.y + 0.5) + PLATFORM_TOP;
        return Array.from({length: MAX_WAITING}, (_, i) => {
            const place = (i - (MAX_WAITING - 1) / 2) * 0.09;
            return along
                ? {x: object.x + 0.5 + place, y: object.y + 0.5 + side * SIDEWALK, height: ground}
                : {x: object.x + 0.5 + side * SIDEWALK, y: object.y + 0.5 + place, height: ground};
        });
    }

    /**
     * Where the people wait at a train station (on the platform at its ends, next to the building) and at an
     * airport (in front of the terminal). The places are in the coordinates of the models, turned like them.
     */
    stationSpots(object) {
        const level = object.level ?? 1;
        const local = [];
        if (object.type === "train_station") {
            const end = {1: 0.7, 2: 1.0, 3: 1.2}[level] + 0.1;
            for (let y = end; y <= 1.4; y += 0.1) local.push([0.02, y], [0.02, -y]);
        } else {
            const front = {1: 0.63, 2: 0.68, 3: 0.73}[level];
            for (let x = -0.6; x <= 0.35; x += 0.11) local.push([x, front]);
        }
        const [w, h] = objectSize(object.type, object.rot);
        const center = {x: object.x + w / 2, y: object.y + h / 2};
        // the platform lies on the highest corner of the ground under the station, like the model
        let ground = -Infinity;
        for (const cell of footprint(object.type, object.x, object.y, object.rot)) {
            ground = Math.max(ground, this.terrain.cellY(cell.x, cell.y));
        }
        const top = STATION_TOP[object.type] ?? 0;
        const angle = (-(object.rot ?? 0) * Math.PI) / 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        return local.slice(0, MAX_WAITING * 2).map(([mx, my]) => {
            // the model looks along -z, its y is the game's -z
            const lx = mx;
            const lz = -my;
            return {x: center.x + lx * cos + lz * sin, y: center.y - lx * sin + lz * cos, height: ground + top};
        });
    }

    /** The streets are not empty when the city opens: people are already on their way. */
    populate() {
        const target = this.target();
        for (let i = 0; i < target; i++) this.spawn(this.random());
        for (const stop of this.stops.values()) {
            const count = Math.floor(this.random() * 4 * this.activity());
            for (let i = 0; i < count; i++) this.addWaiting(stop, this.newWalker([], null));
        }
    }

    activity() {
        const hour = Math.floor(dayMinute(Date.now()) / 60) % 24;
        return ACTIVITY[hour];
    }

    target() {
        return Math.round(this.capacity * this.activity());
    }

    newWalker(points, goal) {
        return {
            look: Math.floor(this.random() * LOOK_COUNT),
            points,
            cells: [],
            goal,
            at: 0,
            index: 0,
            phase: this.random() * 10,
            x: points[0]?.x ?? 0,
            y: points[0]?.y ?? 0,
            dx: 0,
            dy: 1,
        };
    }

    /**
     * A new person on the way somewhere, what for depends on the time of day.
     *
     * @param {number} progress - How far along the way it is already, 0 at the door.
     */
    spawn(progress = 0) {
        const part = partOfDay(Math.floor(dayMinute(Date.now()) / 60) % 24);
        const trips = TRIPS[part].filter(([from, to]) => this.hasPlaces(from) && this.hasPlaces(to));
        if (trips.length === 0) return;
        const [from, to] = pickWeighted(this.random, trips);
        const start = this.pickPlace(from);
        const goal = this.pickPlace(to);
        if (start == null || goal == null || start === goal) return;
        this.send(start, goal, progress);
    }

    hasPlaces(kind) {
        return kind === "stop" ? [...this.stops.values()].length > 0 : this.places[kind].length > 0;
    }

    pickPlace(kind) {
        const list = kind === "stop" ? [...this.stops.values()] : this.places[kind];
        return list.length === 0 ? null : list[Math.floor(this.random() * list.length)];
    }

    /**
     * Sends a person from one place (or stop) to another over the roads and paths.
     */
    send(start, goal, progress = 0) {
        if (this.walkers.length >= MAX_PEOPLE || start.doors.length === 0 || goal.doors.length === 0) return;
        const from = start.doors[Math.floor(this.random() * start.doors.length)];
        const to = goal.doors[Math.floor(this.random() * goal.doors.length)];
        const cells = this.findWay(from.cell, to.cell);
        if (cells == null) return;
        const side = this.random() < 0.5 ? -1 : 1;
        const points = [start.spot ?? from.point, ...this.sidewalk(cells, side)];
        points.push(goal.spot != null ? {x: goal.spot.x, y: goal.spot.y} : to.point);
        const walker = this.newWalker(points, goal);
        walker.cells = cells;
        // already on the way: somewhere along it
        if (progress > 0) {
            walker.index = Math.floor(progress * (points.length - 1));
            walker.x = points[walker.index].x;
            walker.y = points[walker.index].y;
        }
        this.walkers.push(walker);
    }

    /** Shortest way between two cells over walkable cells, null if there is none. */
    findWay(from, to) {
        const start = cellIndex(from.x, from.y);
        const end = cellIndex(to.x, to.y);
        const previous = new Int32Array(GRID_SIZE * GRID_SIZE).fill(-2);
        previous[start] = -1;
        const queue = [start];
        for (let head = 0; head < queue.length; head++) {
            const index = queue[head];
            if (index === end) {
                const cells = [];
                for (let i = index; i !== -1; i = previous[i]) cells.push(i);
                return cells.reverse();
            }
            const x = index % GRID_SIZE;
            const y = Math.floor(index / GRID_SIZE);
            for (const [dx, dy] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
            ]) {
                const nx = x + dx;
                const ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
                const next = cellIndex(nx, ny);
                if (previous[next] !== -2 || this.walkable[next] === 0) continue;
                previous[next] = index;
                queue.push(next);
            }
        }
        return null;
    }

    /**
     * Points along the cells on one side of the road, on footpaths nearly in the middle.
     */
    sidewalk(cells, side) {
        return cells.map((index, i) => {
            const x = index % GRID_SIZE;
            const y = Math.floor(index / GRID_SIZE);
            const before = cells[Math.max(i - 1, 0)];
            const after = cells[Math.min(i + 1, cells.length - 1)];
            const dx = (after % GRID_SIZE) - (before % GRID_SIZE);
            const dy = Math.floor(after / GRID_SIZE) - Math.floor(before / GRID_SIZE);
            const length = Math.hypot(dx, dy) || 1;
            const offset = (this.walkable[index] === 2 ? PATH_SIDE : SIDEWALK) * side;
            return {x: x + 0.5 - (dy / length) * offset, y: y + 0.5 + (dx / length) * offset};
        });
    }

    addWaiting(stop, walker) {
        const spot = stop.spots[stop.waiting.length];
        // more don't fit, they walk on
        if (spot == null) return;
        walker.x = spot.x;
        walker.y = spot.y;
        walker.height = spot.height;
        walker.points = [];
        walker.waiting = stop;
        walker.dx = 0;
        walker.dy = 1;
        stop.waiting.push(walker);
        if (!this.walkers.includes(walker)) this.walkers.push(walker);
    }

    /**
     * A vehicle stops: some get off and walk on, the people who wait get on.
     *
     * @param {Object} vehicle - Vehicle state of the fleet.
     * @param {number} stopId
     */
    vehicleAtStop(vehicle, stopId) {
        const stop = this.stops.get(stopId);
        let riders = this.riders.get(vehicle.id) ?? Math.round(vehicle.capacity * 0.3 * this.activity());
        if (stop != null) {
            const share = ALIGHT[0] + this.random() * (ALIGHT[1] - ALIGHT[0]);
            const off = Math.min(riders, Math.round(riders * share));
            riders -= off;
            const part = partOfDay(Math.floor(dayMinute(Date.now()) / 60) % 24);
            for (let i = 0; i < Math.min(off, 4); i++) {
                const goal = this.pickPlace(AFTER_RIDE[part]) ?? this.pickPlace("home");
                if (goal != null) this.send(stop, goal);
            }
            const on = stop.waiting.length;
            for (const walker of stop.waiting) this.walkers.splice(this.walkers.indexOf(walker), 1);
            stop.waiting = [];
            // and some who came from places nobody sees
            riders += on + Math.round(this.random() * 3 * this.activity());
        }
        this.riders.set(vehicle.id, Math.min(riders, vehicle.capacity));
    }

    /**
     * Moves the people and puts them and the heads in the windows on screen.
     *
     * @param {number} dt
     * @param {THREE.Camera} camera
     * @param {Object[]} vehicles - The vehicle states that are shown.
     * @param {Map<number|string, THREE.Object3D[]>} units - Models of the vehicles.
     * @param {boolean} walking - False during a test, then only the vehicles have people.
     */
    animate(dt, camera, vehicles, units, walking = true) {
        if (this.walkable == null) return;
        // new people come out of the doors, others went in
        this.carry += dt * SPAWN_RATE;
        for (; this.carry >= 1; this.carry--) {
            if (this.walkers.length < this.target()) this.spawn();
        }
        // and some come to the stops from places that aren't seen
        for (const stop of this.stops.values()) {
            if (this.random() < dt * ARRIVALS * this.activity()) this.addWaiting(stop, this.newWalker([], null));
        }
        const view = new THREE.Vector3();
        camera.getWorldDirection(view);
        let count = 0;
        const finished = [];
        for (const walker of this.walkers) {
            if (walker.waiting == null && this.walk(walker, dt)) {
                finished.push(walker);
                continue;
            }
            if (count >= MAX_PEOPLE) continue;
            walker.phase += dt * STEPS;
            const moving = walker.waiting == null;
            // seen from behind when walking away from the camera, the people at the stops look at it
            const back = moving && walker.dx * view.x + walker.dy * view.z > 0;
            const step = moving ? Math.floor(walker.phase) % 4 : 0;
            const frame = (back ? FRAMES.back : FRAMES.front) + [0, 1, 0, 2][step];
            const height = walker.height ?? this.terrain.heightAt(walker.x, walker.y) + ROAD_TOP;
            this.offsets.setXYZ(count, walker.x, height, walker.y);
            this.frames.setXY(count, frame, walker.look);
            count++;
        }
        for (const walker of finished) this.arrive(walker);
        this.mesh.geometry.instanceCount = walking ? count : 0;
        this.offsets.needsUpdate = true;
        this.frames.needsUpdate = true;
        this.placeHeads(vehicles, units);
    }

    /** @returns {boolean} true at the end of the way. */
    walk(walker, dt) {
        let left = dt * SPEED;
        while (left > 0) {
            const next = walker.points[walker.index + 1];
            if (next == null) return true;
            const dx = next.x - walker.x;
            const dy = next.y - walker.y;
            const distance = Math.hypot(dx, dy);
            if (distance > 0.0001) {
                walker.dx = dx / distance;
                walker.dy = dy / distance;
            }
            if (distance <= left) {
                walker.x = next.x;
                walker.y = next.y;
                walker.index++;
                left -= distance;
            } else {
                walker.x += (dx / distance) * left;
                walker.y += (dy / distance) * left;
                left = 0;
            }
        }
        return false;
    }

    /** At the end of the way: into the building, or wait at the stop. */
    arrive(walker) {
        this.walkers.splice(this.walkers.indexOf(walker), 1);
        // the stop of the city as it is now, it may have been built again meanwhile
        const stop = walker.goal?.station != null ? this.stops.get(walker.goal.object.id) : null;
        if (stop != null) this.addWaiting(stop, walker);
    }

    /**
     * Heads in the windows of buses and trains, as many as are on board.
     */
    placeHeads(vehicles, units) {
        const matrix = new THREE.Matrix4();
        const seat = new THREE.Matrix4();
        let count = 0;
        for (const vehicle of vehicles) {
            const riders = vehicle.passengers?.length || this.riders.get(vehicle.id) || 0;
            const height = SEAT_HEIGHT[vehicle.type];
            const models = units.get(vehicle.id);
            // vehicles in the depot are not seen
            if (riders === 0 || height == null || models == null || vehicle.running === false) continue;
            const seats = models.flatMap((unit) => (unit.userData.seats ?? []).map((s) => ({unit, ...s})));
            if (seats.length === 0) continue;
            // half full looks full: people sit at the windows first
            const share = Math.min((riders / Math.max(vehicle.capacity, 1)) * WINDOW_FIRST, 1);
            const shown = Math.ceil(share * seats.length);
            for (let i = 0; i < shown && count < this.heads.instanceMatrix.count; i++) {
                // always the same seats in the same order, so nobody jumps around
                const place = seats[(i * 7 + vehicle.id * 3) % seats.length];
                place.unit.updateMatrix();
                const out = place.unit.userData.side + 0.002;
                const scale = HEAD_SCALE[vehicle.type] ?? 1;
                seat.makeRotationY((place.side * Math.PI) / 2)
                    .scale(new THREE.Vector3(scale, scale, scale))
                    .setPosition(place.side * out, height, place.z);
                matrix.multiplyMatrices(place.unit.matrix, seat);
                this.heads.setMatrixAt(count, matrix);
                this.rows.setX(count, (vehicle.id * 13 + i * 5) % LOOK_COUNT);
                count++;
            }
        }
        this.heads.count = count;
        this.heads.instanceMatrix.needsUpdate = true;
        this.rows.needsUpdate = true;
    }

    setLight(color) {
        this.material.uniforms.uLight.value.copy(color);
    }
}
