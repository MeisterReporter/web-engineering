import express from "express";
import path from "path";
import {fileURLToPath} from "url";
import {authRoutes, requireLogin} from "./auth.js";
import {accountRoutes} from "./account.js";
import {cityRoutes, terrainRoutes} from "./city.js";
import {soloRoutes} from "./stability.js";
import {leaderboardRoutes, pvpRoutes} from "./pvp.js";
import {fleetRoutes} from "./fleet.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

/**
 * Builds the express app. Everything with side effects (database, mails) is passed in,
 * so the tests can use an in-memory database and collect the mails.
 *
 * @param {Object} options
 * @param {import("better-sqlite3").Database} options.db
 * @param {(mail: Object) => Promise<void>} options.sendMail
 * @param {string} [options.appUrl]
 * @param {import("./tiles.js").TileLoader} options.tiles
 * @param {string} [options.appUrl]
 * @param {boolean} [options.secureCookies]
 * @returns {import("express").Express}
 */
export function createApp({db, sendMail, tiles, appUrl = "http://localhost:5173", secureCookies = false}) {
    const app = express();
    app.use(express.json({limit: "1mb"}));

    // API

    app.get("/api", (request, response) => {
        response.json({
            version: "1.0.0",
            status: "ok",
        });
    });

    app.use("/api/auth", authRoutes({db, sendMail, appUrl, secureCookies}));
    app.use("/api/me", requireLogin(db), accountRoutes({db}));
    app.use("/api/city", requireLogin(db), cityRoutes({db, tiles}));
    app.use("/api/terrain", requireLogin(db), terrainRoutes({tiles}));
    app.use("/api/solo", requireLogin(db), soloRoutes({db}));
    app.use("/api/pvp", requireLogin(db), pvpRoutes({db}));
    app.use("/api/leaderboard", requireLogin(db), leaderboardRoutes({db}));
    app.use("/api/fleet", requireLogin(db), fleetRoutes({db}));

    app.use("/api", (request, response) => {
        response.status(404).json({error: "not_found"});
    });

    // Frontend (built by vite, during development the vite dev server is used instead)
    app.use(express.static(path.join(rootDir, "frontend", "dist")));

    return app;
}
