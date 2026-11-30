import request from "supertest";
import {createApp} from "./app.js";
import {PNG} from "pngjs";
import {openDatabase} from "./db.js";
import {TileLoader} from "./tiles.js";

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
