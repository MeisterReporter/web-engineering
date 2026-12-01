import {api, ApiError} from "../api.js";
import {applyTranslations, formatNumber, language, setLanguage, t} from "../i18n.js";
import {initTabPane} from "../components/tabs.js";
import {DEMOLISH_REFUND, UNDO_SECONDS} from "@shared/balancing.js";
import {buildCost, buildingStats, cityStats, isMovable, moveFee} from "@shared/buildings.js";
import {checkPlacement, isUnderground, objectSize, Occupancy} from "@shared/grid.js";
import {GameScene} from "./scene.js";
import {Terrain} from "./terrain.js";
import {CityView, MODEL_NAMES} from "./cityview.js";
import {model, preloadModels, setGlow} from "./models.js";
import {Particles} from "./particles.js";
import {CityEffects} from "./effects.js";
import {daylight, dayMinute} from "./daylight.js";
import {pickLocation} from "./worldmap.js";
import {BuildMenu} from "./buildmenu.js";
import {ObjectPanel} from "./objectpanel.js";
import {LineView} from "./lineview.js";
import {People} from "./people.js";
import {BUILDINGS, VEHICLES} from "@shared/balancing.js";
import {gameYear} from "@shared/era.js";
import {gameMinute} from "@shared/timetable.js";
import {partNames} from "@shared/vehicles.js";
import {TestMode} from "./testmode.js";
import {showResult} from "./results.js";
import {showAttackLog, showLeaderboard} from "./panels.js";
import {SettingsPanel} from "./settingspanel.js";
import {FleetWindow} from "./fleetwindow.js";
import {Workshop} from "./workshop.js";
import {StaffView} from "./staffview.js";
import {CompanyWindow} from "./companywindow.js";
import {LabView} from "./labview.js";
import {PoliticsView} from "./politicsview.js";
import {VehiclePreview} from "./vehiclepreview.js";
import {drawLogo} from "./vehiclemodel.js";
import {SidePanel} from "../components/panels.js";
import "../components/slider.js";
import {keepFullscreen} from "./fullscreen.js";
import {EventsView} from "./events.js";
import {Dialog} from "./dialog.js";
import {Tutorials} from "./tutorial.js";
import {stationNames} from "./network.js";
import {sound} from "./sound.js";
import {Cues, Soundscape} from "./soundscape.js";
import {TitleScreen} from "./titlescreen.js";
import {fillKeyHints, fillLegend, ModeBar} from "./modebar.js";

const TOAST_DURATION = 3000;

/** Roads, rails, power lines and cables are drawn by dragging. */
function isStraightTrack(type) {
    const building = BUILDINGS[type];
    return (building?.track != null && building.curve == null) || building?.wire != null;
}

/**
 * Cells from a to b (both included) where every cell touches the one before at a side, so the track is
 * connected.
 */
function gridSteps(a, b) {
    const cells = [{...a}];
    let {x, y} = a;
    while (x !== b.x || y !== b.y) {
        if (Math.abs(b.x - x) >= Math.abs(b.y - y)) x += Math.sign(b.x - x);
        else y += Math.sign(b.y - y);
        cells.push({x, y});
    }
    return cells;
}
/** The client asks for money, rates and events this often, the server rolls the events then. */
const STATUS_SECONDS = 20;
/** Game minutes between two updates of the departure board of a selected station. */
const STATION_REFRESH = 5;
// holding the mouse this long on a building picks it up to move it
const LONG_PRESS_MS = 600;
const PRESS_SLOP = 8;
// tools that the cancel button (and Esc) ends
// the build mode has its cancel button next to the tools, moving and demolishing are ended with the check
// mark or the cross of the mode bar, the build menu waits meanwhile
const CANCELLING = ["build"];
const CONFIRMED = ["move", "demolish"];
// what the colors of the views mean
const LEGENDS = {
    access: [
        {color: "--color-win", key: "reached"},
        {color: "--color-lose", key: "cut"},
        {color: "--color-mute", key: "free"},
    ],
    power: [
        {color: "--color-win", key: "supplied"},
        {color: "--color-lose", key: "unsupplied"},
        {color: "--color-bus", key: "grid"},
        {color: "--color-bus", key: "reach", ring: true},
    ],
};
// map views with their own button
const VIEWS = ["access", "power"];
// whether the routes of the lines are shown on the map
const ROUTES_KEY = "routes";
// effects that are needed at once, they are loaded when the sound starts
const QUICK_SOUNDS = ["ui_click", "ui_tab", "ui_open", "ui_close", "ui_error", "ui_toast", "build_place", "build_road"];
// the music of the night starts when it is this dark
const NIGHT_MUSIC = 0.55;

class Game {
    city = null;
    stats = null;
    terrain = null;
    hover = null;
    // {mode: "build", type, rot} | {mode: "demolish", marked} | {mode: "inspect"} | {mode: "line", type, stops}
    // | {mode: "move", object, rot, others, target}: others is the occupancy without the object, target the
    // corner of the new place
    tool = {mode: "inspect"};
    undoUntil = 0;
    // actions are sent one after another, so fast clicks (e.g. for a road) don't get lost
    actions = Promise.resolve();

    constructor() {
        this.scene = new GameScene(document.getElementById("game-canvas"), {
            onClick: (cell, event) => this.click(cell, event),
            onHover: (cell) => {
                this.hover = cell;
                this.updateFootprint();
            },
            canPaint: (event) => this.canDrag(event),
            onPaint: (phase, cell, event) => {
                if (this.tool.mode === "move") this.dragMoving(phase, cell);
                else if (this.tool.mode === "demolish") this.paintDemolish(phase, cell);
                else this.paintTrack(phase, cell, event);
            },
        });
        this.particles = new Particles();
        this.scene.scene.add(this.particles.points);
        this.scene.onUpdate((dt, time) => {
            this.terrain?.update(time);
            if (this.testMode?.active) {
                this.testMode.update(dt);
                this.updateHealth(this.testMode.health);
            } else {
                // the people at the stops get on and off
                this.lineView?.animate(dt, (vehicle, stop) => this.people?.vehicleAtStop(vehicle, stop));
            }
            if (this.lineView != null) {
                const {shown, meshes} = this.lineView;
                this.people?.animate(dt, this.scene.camera, shown, meshes, !this.testMode?.active);
            }
            this.effects?.animate(dt, time);
            this.lineView?.smoke(dt);
            this.cityView?.animate(dt, this.effects?.windStrength, this.effects?.windAngle);
            this.particles.update(dt, this.scene.camera, this.scene.renderer.domElement.height);
            this.updateDaylight(time);
            this.updateSound(dt);
            this.tickMoney(dt);
            this.updateUndo();
            this.updateClock();
        });

        this.buildMenu = new BuildMenu(document.getElementById("build-menu"), (type) => {
            this.setTool(type == null ? {mode: "inspect"} : {mode: "build", type, rot: 0});
        });
        initTabPane(document.getElementById("build-menu"));
        this.objectPanel = new ObjectPanel(document.getElementById("object-panel"), {
            onUpgrade: (object) => this.action("POST", `/city/objects/${object.id}/upgrade`, object.id),
            onDemolish: (object) => this.action("DELETE", `/city/objects/${object.id}`, null),
            onClose: () => this.select(null),
            onOpenLine: (line) => {
                this.fleetWindow.selectedLine = line.id;
                this.fleetWindow.open("lines");
            },
            onNewLine: (type, stop) => this.startLine(type, [stop.id]),
            onOpenLab: () => SidePanel.open(document.getElementById("lab-window")),
            onOpenCompany: () => SidePanel.open(document.getElementById("company-window")),
            onOpenPolitics: () => SidePanel.open(document.getElementById("politics-window")),
            onAction: (method, url, body) => this.action(method, url, this.selected?.id ?? null, body),
        });

        const preview = new VehiclePreview();
        this.fleetWindow = new FleetWindow(document.getElementById("fleet-window"), {
            preview,
            onAction: (method, url, body) => this.action(method, url, null, body),
            onNewLine: (type) => this.startLine(type),
            onEditStops: (line) => this.startLine(line.type, [...line.stops], line.id),
            toast: (message, type) => this.toast(message, type),
        });
        // lab, company and politics open at their buildings
        const lab = document.getElementById("lab-window");
        this.labView = new LabView(lab.querySelector(".lab"), {
            onAction: (method, url, body) => this.action(method, url, null, body),
            onDesign: (design, type) => this.workshop.open(design, type),
            onMarket: () => this.fleetWindow.open("market"),
        });
        this.loadOnOpen("lab-window", async () => {
            this.city.lab = await api("GET", "/city/lab");
            this.labView.render(this.city);
        });
        this.companyWindow = new CompanyWindow(document.getElementById("company-window"), {
            getCity: () => this.city,
            getUser: () => this.user,
            preview,
            onAction: (method, url, body) => this.action(method, url, null, body),
            onUser: (user) => {
                this.user = user;
                this.updateCity();
            },
            toast: (message, type) => this.toast(message, type),
        });
        this.staffView = new StaffView(document.getElementById("staff-window"), {
            getCity: () => this.city,
            onAction: (method, url, body) => this.action(method, url, null, body),
        });
        this.workshop = new Workshop(document.getElementById("workshop"), {
            getCity: () => this.city,
            onAction: (method, url, body) => this.action(method, url, null, body),
        });
        const draft = document.getElementById("line-draft");
        draft.querySelector(".finish").addEventListener("click", () => this.finishLine());
        draft.querySelector(".undo-stop").addEventListener("click", () => {
            this.tool.stops.pop();
            this.updateDraft();
        });
        draft.querySelector(".cancel").addEventListener("click", () => this.setTool({mode: "inspect"}));

        document.getElementById("solo-button").addEventListener("click", (e) => {
            e.preventDefault();
            this.startTest("solo");
        });
        document.getElementById("pvp-button").addEventListener("click", () => this.startTest("pvp"));
        document.getElementById("result-back").addEventListener("click", () => this.backToCity());
        this.dialog = new Dialog(document.getElementById("dialog"));
        this.tutorials = new Tutorials({
            dialog: this.dialog,
            state: () => ({
                city: this.city,
                user: this.user,
                stats: this.stats,
                // one at a time: a tutorial waits for the news that is open
                paused: this.testMode?.active || this.titleOpen || this.newsOpen,
            }),
            onSeen: (key) => api("PATCH", "/me", {tutorialSeen: key}).catch(() => {}),
        });
        document
            .querySelector("#fleet-window .tab[for=fleet-tenders]")
            .addEventListener("click", () => this.tutorials.notify("tenders"));
        // the tutorials to look at again
        const help = document.getElementById("help-panel");
        help.addEventListener("panel-open", () =>
            this.tutorials.fillList(help.querySelector(".tutorial-list"), () => SidePanel.close(help)),
        );
        this.events = new EventsView({
            popup: document.getElementById("event-popup"),
            panel: document.getElementById("events-panel"),
            badge: document.querySelector("#events-button .badge"),
            onAction: (method, url, body) => this.action(method, url, null, body),
            quests: document.getElementById("quest-panel"),
        });
        document
            .getElementById("politics-window")
            .addEventListener("panel-open", () => this.tutorials.notify("politics"));
        this.politicsView = new PoliticsView(document.getElementById("politics-window"), {
            getCity: () => this.city,
            onAction: (method, url, body) => this.action(method, url, null, body),
        });
        this.settingsPanel = new SettingsPanel(document.getElementById("settings-panel"), {
            onChangeLand: () => this.changeLand(),
        });
        document.getElementById("rotate-button").addEventListener("click", () => this.rotate());
        document.getElementById("cancel-button").addEventListener("click", () => this.cancel());
        this.soundscape = new Soundscape();
        this.cues = new Cues();
        this.listenForSounds();
        keepFullscreen();
        // the title screen with its montage comes first, the city loads behind it
        this.titleScreen = new TitleScreen(document.getElementById("title-screen"), {
            songTime: () => (sound.song?.mood === "title" && !sound.song.audio.paused ? sound.songTime : null),
            play: (name, volume) => sound.play(name, {volume}),
            fade: (volume) => sound.fadeSong(volume),
            onPlay: () => this.leaveTitle(),
        });
        this.titleScreen.start();
        addEventListener("keydown", (e) => {
            if (this.titleScreen.open && (e.key === "Enter" || e.key === " ")) this.leaveTitle();
        });
        for (const view of VIEWS) {
            document
                .getElementById(`view-${view}`)
                .addEventListener("click", () => this.setView(this.view === view ? null : view));
        }
        document.getElementById("toggle-routes").addEventListener("click", () => this.showRoutes(!this.routesVisible));
        // another window closed the one of the building, then it isn't selected any more
        document.getElementById("object-panel").addEventListener("panel-close", () => {
            if (this.selected != null) this.select(null);
        });
        // on a phone the hints talk about tapping and the buttons instead of the keys
        addEventListener("pointerdown", (e) => (this.touch = e.pointerType === "touch"), {capture: true});
        this.loadOnOpen("attack-panel", () =>
            Promise.all([
                showAttackLog(document.getElementById("log-section")),
                showLeaderboard(document.getElementById("leaderboard-section")),
            ]),
        );

        document.getElementById("tool-inspect").addEventListener("click", () => this.setTool({mode: "inspect"}));
        document
            .getElementById("tool-demolish")
            .addEventListener("click", () => this.setTool({mode: "demolish", marked: new Set()}));
        document
            .getElementById("tool-move")
            .addEventListener("click", () => this.setTool({mode: "move", object: null}));
        this.modeBar = new ModeBar(document.getElementById("mode-bar"), {
            onRotate: () => this.rotate(),
            onConfirm: () => this.confirm(),
            onCancel: () => this.cancel(),
        });
        // the short names of the buttons are their labels too
        document.getElementById("undo-button").dataset.key = t("keys.undo");
        for (const button of document.querySelectorAll("[data-tip]"))
            button.setAttribute("aria-label", button.dataset.tip);
        const canvas = document.getElementById("game-canvas");
        canvas.addEventListener("pointerdown", (e) => this.pressStart(e));
        canvas.addEventListener("pointermove", (e) => {
            if (this.press != null && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > PRESS_SLOP) {
                this.pressEnd();
            }
        });
        for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
            canvas.addEventListener(type, () => this.pressEnd());
        }
        document.getElementById("undo-button").addEventListener("click", () => this.action("POST", "/city/undo"));

        // the panels start below the top bar, which gets higher when its values wrap
        const hud = document.getElementById("hud-top");
        new ResizeObserver(() => document.body.style.setProperty("--hud-top", `${hud.offsetHeight}px`)).observe(hud);

        addEventListener("keydown", (e) => {
            if (e.target instanceof HTMLInputElement) return;
            if (e.key === "Escape") {
                this.cancel();
            } else if (e.key === "Enter" && CONFIRMED.includes(this.tool.mode)) {
                this.confirm();
            } else if (/^[1-6]$/.test(e.key) && !e.ctrlKey && !e.altKey) {
                // the tools and views have their numbers
                document.querySelector(`#hud-bottom .tools [data-key="${e.key}"]`)?.click();
            } else if (e.key.toLowerCase() === "r") {
                this.rotate();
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

        // the language of the account wins over the one saved in the browser
        if (this.user.language != null && this.user.language !== language()) {
            setLanguage(this.user.language);
            location.reload();
            return;
        }
        document.querySelector("#settings-panel .username").textContent = this.user.username;

        await preloadModels([...MODEL_NAMES, ...partNames(), "passenger"]);
        this.testMode = new TestMode({
            panel: document.getElementById("test-panel"),
            scene: this.scene,
            model,
            onFinish: (inputs) => this.finishTest(inputs),
            toast: (message, type) => this.toast(message, type),
        });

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
        setInterval(() => this.refreshStatus(), STATUS_SECONDS * 1000);
    }

    /**
     * Money, rates and events from the server. The objects stay, so the vehicles keep driving.
     */
    async refreshStatus() {
        if (this.city == null || this.testMode.active) return;
        let answer;
        try {
            answer = await api("GET", "/city/status");
        } catch {
            // the next try comes soon
            return;
        }
        // ordered vehicles that arrived put the whole city together again, they start to drive then
        const arrived = (this.city.orders ?? []).filter((o) => !answer.orders.some((now) => now.id === o.id));
        if (arrived.length > 0) {
            Object.assign(this.city, answer);
            this.updateCity();
            for (const order of arrived) this.toast(t("orders.delivered", {name: order.design?.name ?? ""}), "success");
            return;
        }
        const {money, rates, year, founded, effects, events, orders, production} = answer;
        Object.assign(this.city, {money, rates, year, founded, effects, events, orders, production});
        this.events.update(this.city, this.titleOpen || this.dialog.open);
        this.updateWindows();
        this.updateHud();
        this.tutorials.check();
        this.cues.watch(this.city, this.stats);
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

    /**
     * Builds terrain, objects and lines of a city. Used for the own city and for the city of a test.
     */
    showWorld(world, seed) {
        if (this.terrain != null) {
            this.scene.scene.remove(
                this.terrain.group,
                this.cityView.group,
                this.lineView.group,
                this.effects.group,
                this.people.group,
            );
        }
        this.terrain = new Terrain(world, seed);
        this.cityView = new CityView(this.terrain, model);
        this.lineView = new LineView(this.terrain, this.particles);
        this.showRoutes(this.routesVisible);
        this.effects = new CityEffects(this.terrain, this.particles);
        this.people = new People(this.terrain);
        this.scene.scene.add(
            this.terrain.group,
            this.cityView.group,
            this.lineView.group,
            this.effects.group,
            this.people.group,
        );
        this.scene.pickables = [this.terrain.mesh];
        this.cityView.update(world.objects);
        this.lineView.update(world, world.logo ?? null);
        this.effects.update(world);
        this.people.update(world);
    }

    setCity(city) {
        this.city = city;
        this.showWorld(city, city.seed);
        this.select(null);
        this.updateCity();
        this.updateHealth(1);
    }

    /**
     * Has to be called after the objects or the money changed.
     */
    updateCity() {
        this.stats = cityStats(this.city.objects, this.city.vehicles, gameYear(this.city.founded, Date.now()));
        this.cityView.update(this.city.objects);
        this.lineView.update(this.city, this.user.logo);
        this.effects.update(this.city);
        this.people.update(this.city);
        this.updateModeBar();
        this.updateWindows();
        this.events.update(this.city, this.testMode?.active || this.titleOpen || this.dialog.open);
        this.buildMenu.update(this.stats, this.city.money);
        this.tutorials.check();
        this.cues.watch(this.city, this.stats);
        if (this.selected != null) {
            this.select(this.city.objects.find((o) => o.id === this.selected.id) ?? null);
        }
        this.updateHud();
        this.updateFootprint();
    }

    /** The open windows show the new state of the city. */
    updateWindows() {
        this.fleetWindow.update(this.city, this.user);
        this.companyWindow.render();
        if (!document.getElementById("lab-window").classList.contains("hidden")) this.labView.render(this.city);
    }

    /**
     * The server books the money, in between it just ticks with the current rates.
     */
    tickMoney(dt) {
        if (this.city == null) return;
        const before = Math.floor(this.city.money);
        this.city.money = Math.max(this.city.money + ((this.city.rates.income - this.city.rates.upkeep) * dt) / 60, 0);
        if (Math.floor(this.city.money) !== before) {
            this.updateHud();
        }
    }

    /**
     * Loads the content of a side panel whenever it is opened.
     */
    loadOnOpen(id, load) {
        const panel = document.getElementById(id);
        panel.addEventListener("panel-open", async () => {
            try {
                await load(panel);
            } catch (e) {
                this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
            }
        });
    }

    updateClock() {
        const minute = gameMinute(Date.now());
        if (minute === this.shownMinute) return;
        this.shownMinute = minute;
        const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
        document.querySelector("#hud-clock .value").textContent = t("hud.clock", {time});
        // the departure board of a selected station goes on
        if (this.selected != null && BUILDINGS[this.selected.type].station != null && minute % STATION_REFRESH === 0) {
            this.objectPanel.show(this.selected, this.city, this.stats);
        }
        if (this.city?.founded != null) {
            document.querySelector("#hud-year .value").textContent = gameYear(this.city.founded, Date.now());
        }
    }

    /**
     * Day and night with the game clock: the light of the sun, the ground, the shining windows, street
     * lamps and head lights.
     *
     * @param {number} time - Seconds since the start, for blinking lights.
     */
    updateDaylight(time) {
        const day = daylight(dayMinute(Date.now()));
        const night = 1 - day.light;
        this.night = night;
        this.scene.setDaylight(day);
        this.terrain?.setLight(day.color);
        this.particles.setLight(day.color);
        this.people?.setLight(day.color);
        this.effects?.setNight(night, day.color);
        this.lineView?.setNight(night, time);
        setGlow(night);
    }

    updateHealth(health) {
        const element = document.querySelector("#hud-health .value");
        element.textContent = formatNumber(health * 100) + " %";
        element.classList.toggle("text-lose", health < 0.75);
    }

    /**
     * Starts a test: the backend saves a snapshot of the city and returns it with the seed.
     */
    async startTest(mode) {
        let test;
        try {
            test = await api("POST", mode === "solo" ? "/solo" : "/pvp/opponent");
        } catch (e) {
            this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
            return;
        }
        this.mode = mode;
        this.currentTest = test;
        this.setTool({mode: "inspect"});
        this.select(null);
        document.body.classList.add("testing");
        document.querySelectorAll(".side-panel").forEach((panel) => SidePanel.close(panel));
        this.showWorld(test.city, test.seed);
        this.testMode.start(test, this.terrain, this.lineView);
        const opponent = test.city.company ?? test.opponent?.username;
        const title = mode === "solo" ? t("test.soloTitle") : t("test.pvpTitle", {name: opponent});
        document.querySelector("#test-panel .test-title").textContent = title;
    }

    async finishTest(inputs) {
        const url = this.mode === "solo" ? `/solo/${this.currentTest.id}/finish` : `/pvp/${this.currentTest.id}/finish`;
        try {
            const result = await api("POST", url, {inputs});
            // in the solo test the player defends, in PvP the player attacks
            const won = this.mode === "solo" ? result.defenderWon : !result.defenderWon;
            sound.play(won ? "jingle_victory" : "jingle_defeat");
            showResult(document.getElementById("result"), {won, result, mode: this.mode});
        } catch (e) {
            this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
            this.backToCity();
        }
    }

    async backToCity() {
        document.getElementById("result").classList.add("hidden");
        document.body.classList.remove("testing");
        this.testMode.stop();
        this.setCity(await api("GET", "/city"));
        this.user = await api("GET", "/me");
        this.updateHud();
    }

    updateHud() {
        const net = this.city.rates.income - this.city.rates.upkeep;
        document.querySelector("#hud-money .rate").textContent = t("hud.rate", {
            value: (net >= 0 ? "+" : "") + formatNumber(net, 1),
        });
        document.querySelector("#hud-money .value").textContent = formatNumber(Math.floor(this.city.money));
        document.querySelector("#hud-value .value").textContent = formatNumber(this.stats.value);
        document.querySelector("#hud-rating .value").textContent = formatNumber(this.user.rating);
        const power = this.city.rates.energy?.power;
        if (power != null) {
            const hud = document.getElementById("hud-power");
            hud.querySelector(".value").textContent = t("object.mw", {
                value: `${formatNumber(power.demand)} / ${formatNumber(power.usable)}`,
            });
            hud.classList.toggle("shortage", power.demand > power.usable);
        }
        const satisfaction = this.city.rates.satisfaction;
        document.querySelector("#hud-satisfaction .value").textContent =
            satisfaction == null ? "–" : formatNumber(satisfaction * 100) + " %";
        document.querySelector("#hud-company .value").textContent = this.user.company ?? this.user.username;
        drawLogo(document.querySelector("#hud-company canvas"), this.user.logo);
    }

    rotate() {
        if (this.tool.mode !== "build" && this.tool.object == null) return;
        this.tool.rot = (this.tool.rot + 1) % 4;
        this.updateFootprint();
        this.updateModeBar();
    }

    /**
     * Shows which buildings have a way to them or power, a second click on the button goes back.
     *
     * @param {"access"|"power"|null} view
     */
    /** The routes of the lines on the map, the browser remembers whether they are shown. */
    get routesVisible() {
        try {
            return localStorage.getItem(ROUTES_KEY) !== "hidden";
        } catch {
            return true;
        }
    }

    showRoutes(visible) {
        try {
            localStorage.setItem(ROUTES_KEY, visible ? "shown" : "hidden");
        } catch {
            // only for this time then
        }
        this.lineView?.showRoutes(visible);
        document.getElementById("toggle-routes").classList.toggle("active", visible);
    }

    setView(view) {
        this.view = view;
        this.cityView.setView(view);
        for (const name of VIEWS) {
            document.getElementById(`view-${name}`).classList.toggle("active", view === name);
        }
        // the legend stays while the view is on
        const legend = LEGENDS[view]?.map((entry) => ({...entry, text: t(`legend.${view}.${entry.key}`)}));
        fillLegend(document.getElementById("view-legend"), legend ?? null);
    }

    /**
     * Clicks, tabs and windows of the interface. A window that closes because another one opens is quiet.
     */
    listenForSounds() {
        document.addEventListener("click", (e) => {
            const target = e.target.closest("button, .animated-button");
            if (target == null || target.disabled) return;
            if (target.classList.contains("tab")) {
                sound.play("ui_tab");
            } else if (!target.matches(".panel-toggle, .close, .hold")) {
                sound.play("ui_click", {volume: 0.6});
            }
        });
        let closing = null;
        document.addEventListener("panel-open", () => {
            clearTimeout(closing);
            sound.play("ui_open");
        });
        document.addEventListener("panel-close", () => {
            clearTimeout(closing);
            closing = setTimeout(() => sound.play("ui_close"), 0);
        });
        addEventListener("pointerdown", () => sound.preload(QUICK_SOUNDS), {once: true});
    }

    get titleOpen() {
        return this.titleScreen?.open ?? false;
    }

    /** An event or the newspaper is shown, a tutorial waits until it is closed. */
    get newsOpen() {
        return !document.getElementById("event-popup").classList.contains("hidden");
    }

    /** From the title screen into the city: the tutorials and events that waited come now. */
    leaveTitle() {
        if (!this.titleOpen) return;
        this.titleScreen.stop();
        if (this.city == null) return;
        this.events.update(this.city, false);
        this.tutorials.check();
    }

    /**
     * The music follows the time of day, in a test it is fast. The surroundings and engines follow the camera.
     */
    updateSound(dt) {
        if (this.titleOpen) {
            sound.music("title");
            this.soundscape.silence();
            return;
        }
        if (this.city == null) return;
        if (this.testMode?.active) {
            sound.music("rush");
        } else {
            sound.music(this.night > NIGHT_MUSIC ? "night" : "day");
        }
        // the vehicles on the way with the design of the bought vehicle, for the sound of their engine
        this.designs ??= new Map();
        if (this.designs.city !== this.city.vehicles) {
            this.designs = new Map(this.city.vehicles.map((v) => [v.id, v.design]));
            this.designs.city = this.city.vehicles;
        }
        const units = [];
        for (const vehicle of this.lineView?.shown ?? []) {
            const unit = this.lineView.meshes.get(vehicle.id)?.[0];
            if (unit != null) units.push({type: vehicle.type, design: this.designs.get(vehicle.id), unit});
        }
        const target = this.scene.controls.target;
        this.soundscape.update(dt, {
            target: {x: target.x, z: target.z},
            distance: this.scene.controls.distance,
            night: this.night,
            wind: this.effects?.windStrength ?? 0.5,
            city: this.city,
            terrain: this.terrain,
            vehicles: units,
        });
    }

    /** The sound of an action that went through. */
    actionSound(method, url, body) {
        if (method === "POST" && url === "/city/objects") {
            const building = BUILDINGS[body.type];
            sound.play(building.track != null || building.wire != null ? "build_road" : "build_place");
        } else if (url.endsWith("/upgrade")) {
            sound.play("build_upgrade");
        } else if (method === "DELETE" && url.startsWith("/city/objects/")) {
            sound.play("demolish");
        } else if (url.endsWith("/move")) {
            sound.play("move_drop");
        } else if (method === "POST" && url.endsWith("/vehicles")) {
            sound.play("ui_coin");
        }
    }

    /** Stops building, moving or demolishing and lets go of the selected building, like Esc. */
    cancel() {
        this.setTool({mode: "inspect"});
        this.select(null);
    }

    /**
     * The check mark of the mode bar: puts the building on its new place, or demolishes the marked ones.
     */
    confirm() {
        const tool = this.tool;
        if (tool.mode === "move" && tool.object != null && this.moveValid()) {
            const {object, target, rot} = tool;
            this.setTool({mode: "inspect"});
            this.action("POST", `/city/objects/${object.id}/move`, object.id, {...target, rot});
        } else if (tool.mode === "demolish" && tool.marked.size > 0) {
            const ids = [...tool.marked];
            this.setTool({mode: "inspect"});
            for (const id of ids) this.action("DELETE", `/city/objects/${id}`);
        }
    }

    /** Whether the building that is moved fits on its new place and the move can be paid. */
    moveValid() {
        const {object, rot, others, target} = this.tool;
        if (object == null || target == null) return false;
        const placement = checkPlacement({field: this.city, occupancy: others, type: object.type, ...target, rot});
        return placement.error == null && moveFee(object) <= this.city.money;
    }

    /**
     * The mode bar of moving and demolishing: what to do now, the keys or gestures and the buttons.
     */
    updateModeBar() {
        const tool = this.tool;
        if (!CONFIRMED.includes(tool.mode)) {
            this.modeBar.show(null);
            return;
        }
        const point = this.touch ? "tap" : "click";
        const keys = this.touch
            ? []
            : [
                  ["Enter", t("tools.confirm")],
                  ["Esc", t("tools.cancel")],
              ];
        if (tool.mode === "move" && tool.object == null) {
            this.modeBar.show({
                icon: "move",
                title: t("tools.move"),
                status: t("modes.movePick"),
                hints: [[point, t("modes.keys.pick")]],
                canConfirm: false,
            });
        } else if (tool.mode === "move") {
            const valid = this.moveValid();
            const place = this.touch
                ? [
                      ["drag", t("modes.keys.drag")],
                      ["tap", t("modes.keys.jump")],
                  ]
                : [
                      ["click", t("modes.keys.jump")],
                      ["R", t("tools.rotate")],
                  ];
            this.modeBar.show({
                icon: "move",
                title: `${t("tools.move")}: ${t(`buildings.${tool.object.type}`)}`,
                status: valid ? t("modes.moveFee", {fee: formatNumber(moveFee(tool.object))}) : t("modes.moveBlocked"),
                bad: !valid,
                hints: [...place, ...keys],
                canConfirm: valid,
                canRotate: true,
            });
        } else {
            const marked = this.city.objects.filter((o) => tool.marked.has(o.id));
            const refund = marked.reduce((sum, o) => sum + o.spent * DEMOLISH_REFUND, 0);
            const many = this.touch ? [] : [["click", t("modes.keys.markMany")]];
            this.modeBar.show({
                icon: "demolish",
                title: t("tools.demolish"),
                status:
                    marked.length === 0
                        ? t("modes.demolishPick")
                        : t("modes.demolishMarked", {count: marked.length, refund: formatNumber(refund)}),
                hints: [[point, t("modes.keys.mark")], ...many, ...keys],
                canConfirm: marked.length > 0,
            });
        }
    }

    /**
     * Whether a press on the map drags something instead of moving the map: the building that is moved
     * (pressed on its new place), the marking of buildings to demolish and roads and rails with the mouse.
     */
    canDrag(event) {
        const tool = this.tool;
        if (tool.mode === "move" && tool.target != null) {
            const cell = this.scene.cellAt(event);
            const [w, h] = objectSize(tool.object.type, tool.rot);
            const {x, y} = tool.target;
            return cell != null && cell.x >= x && cell.y >= y && cell.x < x + w && cell.y < y + h;
        }
        // on touch one finger moves the map, so only the mouse draws and marks
        if (event.pointerType !== "mouse") return false;
        return tool.mode === "demolish" || (tool.mode === "build" && isStraightTrack(tool.type));
    }

    /** The building that is moved follows the finger or the mouse, held where it was grabbed. */
    dragMoving(phase, cell) {
        const tool = this.tool;
        if (phase === "start" && cell != null) tool.grab = {x: cell.x - tool.target.x, y: cell.y - tool.target.y};
        if (cell == null || tool.grab == null) return;
        const target = {x: cell.x - tool.grab.x, y: cell.y - tool.grab.y};
        if (target.x !== tool.target.x || target.y !== tool.target.y) {
            tool.target = target;
            this.updateFootprint();
            this.updateModeBar();
        }
        if (phase === "end") tool.grab = null;
    }

    /** Dragging with the mouse in the demolish mode marks (or unmarks) everything on the way. */
    paintDemolish(phase, cell) {
        const object = cell == null ? null : this.objectAt(cell);
        if (phase === "start") this.marking = object == null || !this.tool.marked.has(object.id);
        if (object == null) return;
        if (this.marking) this.tool.marked.add(object.id);
        else this.tool.marked.delete(object.id);
        this.showMarks();
    }

    /** The buildings that are about to go are reddish: the one that is moved, the ones to demolish. */
    showMarks() {
        const tool = this.tool;
        const ids =
            tool.mode === "demolish" ? [...tool.marked] : tool.mode === "move" && tool.object ? [tool.object.id] : [];
        this.cityView?.mark(ids);
        this.updateModeBar();
    }

    async changeLand() {
        if (!confirm(t("game.changeLandConfirm"))) {
            return;
        }
        try {
            this.setCity(await this.createCity(true));
        } catch (e) {
            if (e.message !== "cancelled") throw e;
        }
    }

    setTool(tool) {
        this.tool = tool;
        // leaving the build mode lets go of the building in the menu, without starting a mode of its own
        if (tool.mode !== "build" && this.buildMenu.selected != null) this.buildMenu.clear();
        document.getElementById("tool-inspect").classList.toggle("active", tool.mode === "inspect");
        document.getElementById("tool-demolish").classList.toggle("active", tool.mode === "demolish");
        document.getElementById("tool-move").classList.toggle("active", tool.mode === "move");
        document.getElementById("rotate-button").classList.toggle("hidden", tool.mode !== "build");
        document.getElementById("cancel-button").classList.toggle("hidden", !CANCELLING.includes(tool.mode));
        // moving and demolishing take the place of the build menu until they end
        document.getElementById("build-menu").classList.toggle("hidden", CONFIRMED.includes(tool.mode));
        this.updateDraft();
        this.terrain?.showGrid(
            tool.mode === "build" || (tool.mode === "move" && tool.object != null),
            (x, y) => (tool.others ?? this.cityView.occupancy).get(x, y) != null,
        );
        this.updateFootprint();
        this.showMarks();
        if (tool.mode === "build") this.showBuildKeys(tool);
    }

    /** The keys of the build mode as small signs in the toast. */
    showBuildKeys(tool) {
        let hints;
        if (this.touch) {
            hints = [
                ["tap", t("modes.keys.preview")],
                ["tap", t("modes.keys.buildAgain")],
            ];
        } else if (isStraightTrack(tool.type)) {
            hints = [
                ["click", t("modes.keys.draw")],
                ["Shift", t("modes.keys.straight")],
                ["Esc", t("tools.cancel")],
            ];
        } else {
            hints = [
                ["click", t("modes.keys.build")],
                ["R", t("tools.rotate")],
                ["Esc", t("tools.cancel")],
            ];
        }
        const list = document.createElement("ul");
        list.className = "key-hints";
        fillKeyHints(list, hints);
        this.toast(list);
    }

    updateFootprint() {
        if (this.terrain == null || this.testMode?.active) return;
        const cell = this.hover;
        if (cell == null && !(this.tool.mode === "move" && this.tool.object != null)) {
            this.terrain.clearFootprint();
            this.cityView.showReach(null);
            this.cityView.showGhost(null);
            return;
        }
        if (this.tool.mode === "move" && this.tool.object != null) {
            // the building stays where it was put, the pointer only moves it with a click or by dragging
            const {object, rot, target} = this.tool;
            const [w, h] = objectSize(object.type, rot);
            const valid = this.moveValid();
            this.terrain.setFootprint(target.x, target.y, w, h, valid);
            this.cityView.showGhost({...object, ...target, rot}, valid);
            this.cityView.showReach(null);
            return;
        }
        if (this.tool.mode === "build") {
            const {type, rot} = this.tool;
            const [w, h] = objectSize(type, rot);
            const placement = checkPlacement({
                field: this.city,
                occupancy: this.cityView.occupancy,
                type,
                x: cell.x,
                y: cell.y,
                rot,
            });
            const valid = placement.error == null && buildCost(type, placement.bridges) <= this.city.money;
            this.terrain.setFootprint(cell.x, cell.y, w, h, valid);
            this.cityView.showGhost({type, level: 1, x: cell.x, y: cell.y, rot}, valid);
            // how far a substation would reach
            const stats = buildingStats(type, 1);
            const radius = Math.max(stats.supply, stats.railSupply);
            this.cityView.showReach(radius > 0 ? {x: cell.x + w / 2, y: cell.y + h / 2, radius} : null);
        } else {
            this.cityView.showReach(null);
            this.cityView.showGhost(null);
            const object = this.objectAt(cell);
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

    click(cell, event) {
        // on touch there is no hover, so the first tap only shows where the building would go
        if (event?.pointerType === "touch" && this.tool.mode === "build" && cell != null) {
            if (this.hover?.x !== cell.x || this.hover?.y !== cell.y) {
                this.hover = cell;
                this.updateFootprint();
                return;
            }
        }
        if (this.testMode?.active) {
            this.testMode.place(cell);
            return;
        }
        if (cell == null || this.city == null) return;
        // the button was held to pick up a building, that is no click
        if (this.pickedUp) {
            this.pickedUp = false;
            return;
        }
        const object = this.objectAt(cell);
        if (this.tool.mode === "move") {
            this.moveClick(cell, object);
        } else if (this.tool.mode === "line") {
            this.addStop(this.cityView.occupancy.get(cell.x, cell.y));
        } else if (this.tool.mode === "build") {
            const {type, rot} = this.tool;
            this.action("POST", "/city/objects", null, {type, x: cell.x, y: cell.y, rot});
        } else if (this.tool.mode === "demolish") {
            // marked first, the check mark demolishes them all
            if (object == null) return;
            if (this.tool.marked.has(object.id)) this.tool.marked.delete(object.id);
            else this.tool.marked.add(object.id);
            sound.play("ui_click", {volume: 0.5});
            this.showMarks();
        } else {
            this.select(object);
        }
    }

    /**
     * In the move tool the first click picks a building up, every other one puts it there (with the middle
     * on the cell). The check mark puts it down for real.
     */
    moveClick(cell, object) {
        const {object: moving, rot} = this.tool;
        if (moving == null) {
            if (object != null && isMovable(object.type)) this.pickUp(object);
            return;
        }
        const [w, h] = objectSize(moving.type, rot);
        this.tool.target = {x: cell.x - Math.floor((w - 1) / 2), y: cell.y - Math.floor((h - 1) / 2)};
        sound.play("ui_click", {volume: 0.5});
        this.updateFootprint();
        this.updateModeBar();
    }

    pickUp(object) {
        this.select(null);
        sound.play("move_pickup");
        const others = new Occupancy(this.city.objects.filter((o) => o.id !== object.id));
        this.setTool({mode: "move", object, rot: object.rot, others, target: {x: object.x, y: object.y}});
    }

    /**
     * Holding the mouse (or a finger) on a building for a moment picks it up to move it. A small bar
     * at the pointer fills meanwhile.
     */
    pressStart(event) {
        if (this.tool.mode !== "inspect" || event.button !== 0 || this.testMode?.active || this.city == null) return;
        const cell = this.scene.cellAt(event);
        const object = cell == null ? null : this.cityView.occupancy.get(cell.x, cell.y);
        if (object == null || !isMovable(object.type)) return;
        const meter = document.getElementById("press-meter");
        meter.style.left = `${event.clientX}px`;
        meter.style.top = `${event.clientY}px`;
        meter.classList.remove("hidden", "running");
        requestAnimationFrame(() => meter.classList.add("running"));
        this.press = {
            x: event.clientX,
            y: event.clientY,
            timer: setTimeout(() => {
                this.pressEnd();
                this.pickedUp = true;
                this.pickUp(object);
            }, LONG_PRESS_MS),
        };
    }

    pressEnd() {
        if (this.press == null) return;
        clearTimeout(this.press.timer);
        this.press = null;
        document.getElementById("press-meter").classList.add("hidden");
    }

    /**
     * What stands on a cell, or the cable in its ground when nothing stands on it.
     */
    objectAt(cell) {
        const occupancy = this.cityView.occupancy;
        // in the view of the power the cables in the ground come first, they can lie under buildings
        if (this.view === "power") return occupancy.under(cell.x, cell.y) ?? occupancy.get(cell.x, cell.y);
        return occupancy.get(cell.x, cell.y) ?? occupancy.under(cell.x, cell.y);
    }

    /**
     * Roads and rails are drawn while the button is held, with Shift only in a straight line.
     */
    paintTrack(phase, cell, event) {
        if (phase === "start") {
            this.stroke = {start: cell, last: null, cells: new Set()};
        }
        if (cell == null || this.stroke == null) return;
        let target = cell;
        const start = this.stroke.start ?? cell;
        if (event.shiftKey) {
            const horizontal = Math.abs(cell.x - start.x) >= Math.abs(cell.y - start.y);
            target = horizontal ? {x: cell.x, y: start.y} : {x: start.x, y: cell.y};
        }
        for (const step of gridSteps(this.stroke.last ?? target, target)) {
            const key = step.y * 1000 + step.x;
            const occupancy = this.cityView.occupancy;
            const taken = isUnderground(this.tool.type)
                ? occupancy.under(step.x, step.y)
                : occupancy.get(step.x, step.y);
            if (this.stroke.cells.has(key) || taken != null) continue;
            this.stroke.cells.add(key);
            this.action("POST", "/city/objects", null, {type: this.tool.type, x: step.x, y: step.y, rot: 0});
        }
        this.stroke.last = target;
        if (phase === "end") this.stroke = null;
    }

    addStop(object) {
        if (object == null || BUILDINGS[object.type].station !== VEHICLES[this.tool.type].station) {
            this.toast(t("errors.wrong_station"), "error");
            return;
        }
        // a click on the last stop takes it back
        if (this.tool.stops.at(-1) === object.id) {
            this.tool.stops.pop();
        } else if (!this.tool.stops.includes(object.id)) {
            this.tool.stops.push(object.id);
        }
        this.updateDraft();
    }

    /**
     * New line, or new stops for a line: the window is closed while the player clicks the stops on the map.
     */
    startLine(type, stops = [], lineId = null) {
        SidePanel.close(document.getElementById("fleet-window"));
        this.select(null);
        this.setTool({mode: "line", type, stops, lineId});
    }

    stationsFor(type) {
        return this.city.objects.filter((o) => BUILDINGS[o.type].station === VEHICLES[type].station);
    }

    updateDraft() {
        const draft = document.getElementById("line-draft");
        const drawing = this.tool.mode === "line";
        draft.classList.toggle("hidden", !drawing);
        this.cityView?.highlight(drawing ? this.stationsFor(this.tool.type) : [], drawing ? this.tool.stops : []);
        if (!drawing) return;
        draft.querySelector(".hint").textContent = t(this.tool.lineId != null ? "lines.editStops" : "lines.pickStops", {
            type: t(`vehicles.${this.tool.type}`),
            count: this.tool.stops.length,
        });
        const names = stationNames(this.city.objects);
        const list = draft.querySelector(".draft-stops");
        list.replaceChildren(
            ...this.tool.stops.map((id, index) => {
                const item = document.createElement("li");
                item.textContent = `${index + 1}. ${names.get(id) ?? ""}`;
                return item;
            }),
        );
        draft.querySelector(".undo-stop").disabled = this.tool.stops.length === 0;
        draft.querySelector(".finish").disabled = this.tool.stops.length < 2;
    }

    async finishLine() {
        const {type, stops, lineId} = this.tool;
        const before = this.city.lines.length;
        if (lineId != null) {
            await this.action("PATCH", `/city/lines/${lineId}`, null, {stops});
        } else {
            await this.action("POST", "/city/lines", null, {type, stops});
        }
        this.setTool({mode: "inspect"});
        if (lineId != null || this.city.lines.length > before) {
            this.fleetWindow.selectedLine = lineId ?? this.city.lines.at(-1).id;
            this.fleetWindow.open("lines");
        }
    }

    /**
     * Sends a build action and applies the answer (money + objects).
     */
    action(method, url, selectId = null, body = undefined) {
        this.actions = this.actions.then(() => this.send(method, url, selectId, body));
        return this.actions;
    }

    async send(method, url, selectId, body) {
        try {
            const answer = await api(method, url, body);
            Object.assign(this.city, answer);
            this.actionSound(method, url, body);
            // undo only works for build actions
            if (url.startsWith("/city/objects") || url === "/city/undo") {
                this.undoUntil = url === "/city/undo" ? 0 : performance.now() + UNDO_SECONDS * 1000;
            }
            if (selectId != null) {
                this.selected = this.city.objects.find((o) => o.id === selectId) ?? null;
            }
            this.updateCity();
        } catch (e) {
            this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
        }
    }

    updateUndo() {
        const button = document.getElementById("undo-button");
        const left = Math.ceil((this.undoUntil - performance.now()) / 1000);
        button.classList.toggle("hidden", left <= 0);
        if (left > 0) {
            button.dataset.tip = t("tools.undo", {seconds: left});
            button.querySelector(".countdown").textContent = left;
        }
    }

    /**
     * @param {string|HTMLElement} message - Text, or something to show like key hints.
     * @param {"info"|"error"|"success"} [type]
     */
    toast(message, type = "info") {
        sound.play({error: "ui_error", success: "ui_success"}[type] ?? "ui_toast", {volume: 0.7});
        const toast = document.getElementById("toast");
        toast.replaceChildren(message);
        toast.className = type;
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.add("hidden"), TOAST_DURATION);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    applyTranslations();
    const game = new Game();
    game.start();
});
