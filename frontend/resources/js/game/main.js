import {api, ApiError} from "../api.js";
import {applyTranslations, formatNumber, t} from "../i18n.js";
import {initTabPane} from "../components/tabs.js";
import {UNDO_SECONDS} from "@shared/balancing.js";
import {buildCost, cityStats} from "@shared/buildings.js";
import {checkPlacement, objectSize} from "@shared/grid.js";
import {GameScene} from "./scene.js";
import {Terrain} from "./terrain.js";
import {CityView, MODEL_NAMES} from "./cityview.js";
import {model, preloadModels} from "./models.js";
import {pickLocation} from "./worldmap.js";
import {BuildMenu} from "./buildmenu.js";
import {ObjectPanel} from "./objectpanel.js";

const TOAST_DURATION = 3000;

class Game {
    city = null;
    stats = null;
    terrain = null;
    hover = null;
    // {mode: "build", type, rot} | {mode: "demolish"} | {mode: "inspect"}
    tool = {mode: "inspect"};
    undoUntil = 0;
    busy = false;

    constructor() {
        this.scene = new GameScene(document.getElementById("game-canvas"), {
            onClick: (cell) => this.click(cell),
            onHover: (cell) => {
                this.hover = cell;
                this.updateFootprint();
            },
        });
        this.scene.onUpdate((dt, time) => {
            this.terrain?.update(time);
            this.updateUndo();
        });

        this.buildMenu = new BuildMenu(document.getElementById("build-menu"), (type) => {
            this.setTool(type == null ? {mode: "inspect"} : {mode: "build", type, rot: 0});
        });
        initTabPane(document.getElementById("build-menu"));
        this.objectPanel = new ObjectPanel(document.getElementById("object-panel"), {
            onUpgrade: (object) => this.action("POST", `/city/objects/${object.id}/upgrade`, object.id),
            onDemolish: (object) => this.action("DELETE", `/city/objects/${object.id}`, null),
            onClose: () => this.select(null),
        });

        document.getElementById("tool-inspect").addEventListener("click", () => this.setTool({mode: "inspect"}));
        document.getElementById("tool-demolish").addEventListener("click", () => this.setTool({mode: "demolish"}));
        document.getElementById("undo-button").addEventListener("click", () => this.action("POST", "/city/undo"));

        addEventListener("keydown", (e) => {
            if (e.target instanceof HTMLInputElement) return;
            if (e.key === "Escape") {
                this.setTool({mode: "inspect"});
                this.select(null);
            } else if (e.key.toLowerCase() === "r" && this.tool.mode === "build") {
                this.tool.rot = (this.tool.rot + 1) % 4;
                this.updateFootprint();
            } else if (e.key === "z" && e.ctrlKey) {
                this.action("POST", "/city/undo");
            }
        });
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
        this.scene.scene.add(this.terrain.group, this.cityView.group);
        this.scene.pickables = [this.terrain.mesh];
        this.select(null);
        this.updateCity();
    }

    /**
     * Has to be called after the objects or the money changed.
     */
    updateCity() {
        this.stats = cityStats(this.city.objects);
        this.cityView.update(this.city.objects);
        this.buildMenu.update(this.stats, this.city.money);
        if (this.selected != null) {
            this.select(this.city.objects.find((o) => o.id === this.selected.id) ?? null);
        }
        this.updateHud();
        this.updateFootprint();
    }

    updateHud() {
        document.querySelector("#hud-money .value").textContent = formatNumber(Math.floor(this.city.money));
        document.querySelector("#hud-value .value").textContent = formatNumber(this.stats.value);
    }

    setTool(tool) {
        this.tool = tool;
        if (tool.mode !== "build" && this.buildMenu.selected != null) {
            this.buildMenu.select(null);
            return;
        }
        document.getElementById("tool-inspect").classList.toggle("active", tool.mode === "inspect");
        document.getElementById("tool-demolish").classList.toggle("active", tool.mode === "demolish");
        this.terrain?.showGrid(tool.mode === "build", (x, y) => this.cityView.occupancy.get(x, y) != null);
        this.updateFootprint();
        if (tool.mode === "build") {
            this.toast(t("tools.rotateHint"));
        }
    }

    updateFootprint() {
        if (this.terrain == null) return;
        const cell = this.hover;
        if (cell == null) {
            this.terrain.clearFootprint();
            return;
        }
        if (this.tool.mode === "build") {
            const {type, rot} = this.tool;
            const [w, h] = objectSize(type, rot);
            const placement = checkPlacement({
                heights: this.city.heights,
                occupancy: this.cityView.occupancy,
                type,
                x: cell.x,
                y: cell.y,
                rot,
            });
            const valid = placement.error == null && buildCost(type, placement.bridges) <= this.city.money;
            this.terrain.setFootprint(cell.x, cell.y, w, h, valid);
        } else {
            const object = this.cityView.occupancy.get(cell.x, cell.y);
            if (object == null) {
                this.terrain.clearFootprint();
                return;
            }
            const [w, h] = objectSize(object.type, object.rot);
            this.terrain.setFootprint(object.x, object.y, w, h, this.tool.mode !== "demolish");
        }
    }

    select(object) {
        this.selected = object;
        this.objectPanel.show(object, this.city, this.stats);
    }

    click(cell) {
        if (cell == null || this.city == null) return;
        const object = this.cityView.occupancy.get(cell.x, cell.y);
        if (this.tool.mode === "build") {
            const {type, rot} = this.tool;
            this.action("POST", "/city/objects", null, {type, x: cell.x, y: cell.y, rot});
        } else if (this.tool.mode === "demolish") {
            if (object != null) this.action("DELETE", `/city/objects/${object.id}`);
        } else {
            this.select(object);
        }
    }

    /**
     * Sends a build action and applies the answer (money + objects).
     */
    async action(method, url, selectId = null, body = undefined) {
        if (this.busy) return;
        this.busy = true;
        try {
            const answer = await api(method, url, body);
            this.city.money = answer.money;
            this.city.objects = answer.objects;
            this.undoUntil = url === "/city/undo" ? 0 : performance.now() + UNDO_SECONDS * 1000;
            if (selectId != null) {
                this.selected = this.city.objects.find((o) => o.id === selectId) ?? null;
            }
            this.updateCity();
        } catch (e) {
            this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
        } finally {
            this.busy = false;
        }
    }

    updateUndo() {
        const button = document.getElementById("undo-button");
        const left = Math.ceil((this.undoUntil - performance.now()) / 1000);
        button.classList.toggle("hidden", left <= 0);
        if (left > 0) {
            button.title = t("tools.undo", {seconds: left});
            button.querySelector(".countdown").textContent = left;
        }
    }

    toast(message, type = "info") {
        const toast = document.getElementById("toast");
        toast.textContent = message;
        toast.className = type;
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.add("hidden"), TOAST_DURATION);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    applyTranslations();
    const game = new Game();
    window.game = game;
    game.start();

    document.getElementById("settings-button").addEventListener("click", () => {
        document.getElementById("settings").classList.toggle("hidden");
    });
    document.getElementById("change-land").addEventListener("click", async () => {
        document.getElementById("settings").classList.add("hidden");
        if (!confirm(t("game.changeLandConfirm"))) {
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
