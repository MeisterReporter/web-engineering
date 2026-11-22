import {api, ApiError} from "../api.js";
import {GameScene} from "./scene.js";
import {Terrain} from "./terrain.js";
import {CityView, MODEL_NAMES} from "./cityview.js";
import {model, preloadModels} from "./models.js";
import {pickLocation} from "./worldmap.js";

class Game {
    city = null;
    terrain = null;
    hover = null;

    constructor() {
        this.scene = new GameScene(document.getElementById("game-canvas"), {
            onClick: (cell) => this.click(cell),
            onHover: (cell) => {
                this.hover = cell;
            },
        });
        this.scene.onUpdate((dt, time) => this.terrain?.update(time));
    }

    async start() {
        try {
            this.user = await api("GET", "/me");
        } catch (e) {
            if (e instanceof ApiError && e.status === 401) {
                location.href = "/";
                return;
            }
            throw e;
        }

        await preloadModels(MODEL_NAMES);

        let city = null;
        try {
            city = await api("GET", "/city");
        } catch (e) {
            if (!(e instanceof ApiError) || e.code !== "no_city") throw e;
        }
        if (city == null) {
            city = await this.createCity(false);
        }
        this.setCity(city);
        document.getElementById("loading").classList.add("hidden");
    }

    async createCity(restart) {
        const overlay = document.getElementById("world-map-overlay");
        document.getElementById("world-map-cancel").classList.toggle("hidden", !restart);
        document.getElementById("loading").classList.add("hidden");
        const location = await pickLocation(overlay);
        document.getElementById("loading").classList.remove("hidden");
        const city = await api("POST", restart ? "/city/restart" : "/city", location);
        document.getElementById("loading").classList.add("hidden");
        return city;
    }

    setCity(city) {
        this.city = city;
        if (this.terrain != null) {
            this.scene.scene.remove(this.terrain.group, this.cityView.group);
        }
        this.terrain = new Terrain(city.heights, city.seed);
        this.cityView = new CityView(this.terrain, model);
        this.cityView.update(city.objects);
        this.scene.scene.add(this.terrain.group, this.cityView.group);
        this.scene.pickables = [this.terrain.mesh];
        this.updateHud();
    }

    updateHud() {
        document.querySelector("#hud-money .value").textContent = Math.floor(this.city.money).toLocaleString();
    }

    click(cell) {
        console.log("click", cell);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const game = new Game();
    window.game = game;
    game.start();

    document.getElementById("settings-button").addEventListener("click", () => {
        document.getElementById("settings").classList.toggle("hidden");
    });
    document.getElementById("change-land").addEventListener("click", async () => {
        document.getElementById("settings").classList.add("hidden");
        if (!confirm("Deine Stadt wird gelöscht und neu generiert. Rating und Statistiken bleiben. Fortfahren?")) {
            return;
        }
        try {
            game.setCity(await game.createCity(true));
        } catch (e) {
            if (e.message !== "cancelled") throw e;
        }
    });
    document.getElementById("logout").addEventListener("click", async () => {
        await api("POST", "/auth/logout");
        location.href = "/";
    });
});
