import request from "supertest";
import {createApp} from "./app.js";
import {PNG} from "pngjs";
import {openDatabase} from "./db.js";
import {TileLoader} from "./tiles.js";
import {Occupancy} from "../shared/grid.js";

const PASSWORD = "Correct.Horse1";

/**
 * Builds a fake terrarium tile: a gentle slope in x direction with sea in the far west of the tile.
 */
export function fakeTile() {
    const png = new PNG({width: 256, height: 256});
    for (let y = 0; y < 256; y++) {
        for (let x = 0; x < 256; x++) {
            const height = x < 8 ? -5 : 20 + x * 0.5;
            const value = height + 32768;
            const i = (y * 256 + x) * 4;
            png.data[i] = Math.floor(value / 256);
            png.data[i + 1] = Math.floor(value) % 256;
            png.data[i + 2] = Math.floor((value % 1) * 256);
            png.data[i + 3] = 255;
        }
    }
    return PNG.sync.write(png);
}

/**
 * Map tile without any water.
 */
export function fakeMapTile() {
    const png = new PNG({width: 256, height: 256});
    png.data.fill(240);
    return PNG.sync.write(png);
}

/**
 * Creates the app with an in-memory database. Mails are collected in `mails` instead of being sent.
 */
export function createTestApp(options = {}) {
    const db = openDatabase(":memory:");
    const mails = [];
    const app = createApp({
        db,
        sendMail: async (mail) => {
            mails.push(mail);
        },
        tiles: new TileLoader({
            cacheDir: null,
            download: async (url) => (url.includes("openstreetmap") ? fakeMapTile() : fakeTile()),
        }),
        ...options,
    });
    return {app, db, mails};
}

/**
 * Registers, verifies and logs in a user. Returns a supertest agent that keeps the session cookie.
 */
export async function loginAs(app, db, username) {
    await request(app)
        .post("/api/auth/register")
        .send({username, email: `${username}@test.de`, password: PASSWORD});
    db.prepare("UPDATE users SET verified = 1 WHERE username = ?").run(username);
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({username, password: PASSWORD}).expect(200);
    return agent;
}

export {PASSWORD};

/**
 * Lets all ordered vehicles arrive right away and returns the city after the delivery.
 */
export async function deliver(agent, db) {
    db.prepare("UPDATE orders SET ready_at = 0").run();
    return (await agent.get("/api/city").expect(200)).body;
}

/**
 * Two bus stops at the ends of a generated road and a bus depot somewhere.
 */
export async function setupBusLine(agent, city) {
    const occupancy = new Occupancy(city.objects);
    const road = city.objects.filter((o) => o.type === "road");
    const free = (x, y) => occupancy.get(x, y) == null && x >= 0 && y >= 0 && x < 64 && y < 64;
    const spots = [];
    for (const r of road) {
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            if (free(r.x + dx, r.y + dy)) spots.push({x: r.x + dx, y: r.y + dy});
        }
    }
    // the generated roads are all connected, but a stop can fail on a steep cell, so try until two are built
    let objects = city.objects;
    const stops = [];
    const candidates = [spots[0], spots.at(-1), ...spots.slice(1, 10), ...spots.slice(-10, -1)];
    for (const spot of candidates) {
        if (stops.length === 2) break;
        const res = await agent.post("/api/city/objects").send({type: "bus_stop", ...spot});
        if (res.status !== 201) continue;
        objects = res.body.objects;
        stops.push(objects.find((o) => o.type === "bus_stop" && o.x === spot.x && o.y === spot.y).id);
    }
    return {stops, objects};
}

export async function buildDepot(agent, objects) {
    const occupancy = new Occupancy(objects);
    for (let y = 0; y < 60; y++) {
        for (let x = 45; x < 60; x++) {
            if ([0, 1].every((dx) => [0, 1].every((dy) => occupancy.get(x + dx, y + dy) == null))) {
                const res = await agent.post("/api/city/objects").send({type: "bus_depot", x, y});
                if (res.status === 201) return true;
            }
        }
    }
    return false;
}
