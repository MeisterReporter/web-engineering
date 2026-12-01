import {BUILDINGS, EVENTS, START_YEAR} from "@shared/balancing.js";
import {accessibleBuildings, needsAccess} from "@shared/access.js";
import {unlockConditions, unmetConditions} from "@shared/buildings.js";
import {politicsOpen} from "@shared/politics.js";
import {PowerGrid} from "@shared/powergrid.js";
import {driveOf} from "@shared/vehicles.js";
import {t} from "../i18n.js";
import {portraitSrc} from "./dialog.js";

// more new buildings than this at once are introduced together
const MAX_SINGLE_UNLOCKS = 2;
// who introduces the buildings of a category
const GUIDES = {transport: "kalle", destination: "mayor", city: "mayor", infrastructure: "ada"};

const count = (state, type) => state.city.objects.filter((o) => o.type === type).length;
const buildItem = (type) =>
    `#build-menu .tab[for=build-${BUILDINGS[type].category}], #build-menu [data-type="${type}"]`;
const visible = (selector) => {
    const element = document.querySelector(selector);
    return element != null && !element.classList.contains("hidden");
};
// after a tutorial the next one waits this long, so they don't come all at once. The first steps come
// one after another.
const PAUSE_MS = 90 * 1000;

/**
 * The tutorials: `when` decides if it is time for one, the texts are shown one after another, a text with
 * `until` waits until the player has done it. `start` remembers how the city was when it started, `until`
 * gets it as second value. The first steps (intro) explain the game piece by piece, each after the one
 * before. Keys of the texts: tutorial.<key>.<number>.
 */
const INTRO = [
    {
        key: "welcome",
        steps: [{character: "mayor"}, {character: "mayor", target: "#hud-money, #hud-satisfaction, #hud-power"}],
    },
    {key: "camera", steps: [{character: "kalle"}]},
    {
        key: "headquarters",
        steps: [
            {
                character: "kalle",
                target: buildItem("headquarters"),
                until: (s) => count(s, "headquarters") >= 1,
            },
        ],
    },
    {
        key: "roads",
        start: (s) => count(s, "road"),
        steps: [
            {character: "kalle", target: "#build-menu .tab[for=build-transport]"},
            {character: "kalle", target: buildItem("road"), until: (s, roads) => count(s, "road") >= roads + 3},
        ],
    },
    {
        key: "stops",
        steps: [{character: "kalle", target: buildItem("bus_stop"), until: (s) => count(s, "bus_stop") >= 2}],
    },
    {
        key: "line",
        steps: [
            {character: "kalle", target: "#fleet-button", until: () => visible("#fleet-window")},
            {character: "kalle", target: ".new-line button[vehicle=bus]", until: () => visible("#line-draft")},
            {character: "kalle", target: "#line-draft .finish", until: (s) => s.city.lines.length >= 1},
        ],
    },
    {
        key: "depot",
        steps: [{character: "kalle", target: buildItem("bus_depot"), until: (s) => count(s, "bus_depot") >= 1}],
    },
    {
        key: "order",
        steps: [
            {
                character: "kalle",
                target: "#fleet-button, #fleet-window .tab[for=fleet-market]",
                until: () => visible("#fleet-window"),
            },
            {
                character: "kalle",
                target: "#fleet-window .design-card button.rounded",
                until: (s) => (s.city.orders ?? []).length + s.city.vehicles.length > 0,
            },
            {character: "moneta"},
        ],
    },
    {
        key: "crew",
        steps: [
            {character: "kalle", target: "#staff-button", until: () => visible("#staff-window")},
            {character: "kalle"},
        ],
    },
    {key: "timetable", steps: [{character: "kalle", target: "#fleet-button"}, {character: "mayor"}]},
].map((tutorial, index, list) => ({...tutorial, intro: true, after: list[index - 1]?.key ?? null}));

const LATER = [
    {
        key: "events",
        when: (s) => (s.city.events ?? []).some((e) => e.kind !== "tech"),
        steps: [{character: "rita", target: "#events-button"}],
    },
    {
        key: "newspaper",
        when: (s) => (s.city.events ?? []).some((e) => EVENTS[e.kind]?.newspaper),
        steps: [{character: "rita"}, {character: "spin"}],
    },
    {
        key: "grid",
        when: (s) =>
            s.city.objects.length > 0 && !s.city.objects.every((o) => new PowerGrid(s.city.objects).supplied(o)),
        steps: [
            {character: "ada", target: buildItem("substation")},
            {character: "ada", target: buildItem("power_line")},
        ],
    },
    {
        key: "access",
        when: (s) => s.city.objects.some((o) => needsAccess(o.type) && !accessibleBuildings(s.city.objects).has(o)),
        steps: [{character: "kalle", target: buildItem("footpath")}],
    },
    {
        key: "network",
        when: (s) => s.city.lines.length >= 2,
        steps: [{character: "kalle", target: "#fleet-button"}, {character: "kalle"}],
    },
    {
        key: "energy",
        when: (s) => {
            const power = s.city.rates.energy?.power;
            const electric = s.city.vehicles.some((v) => driveOf(v.design).energy === "power");
            return electric || (power != null && power.demand > power.usable * 0.75);
        },
        steps: [{character: "ada", target: "#hud-power"}, {character: "ada"}],
    },
    {
        key: "fuel",
        when: (s) => Object.values(s.city.rates.energy?.fuel ?? {}).some((f) => f.demand > 0 && f.demand >= f.supply),
        steps: [{character: "ada", target: buildItem("fuel_depot")}],
    },
    {
        key: "stored",
        when: (s) => s.city.vehicles.some((v) => v.line_id == null),
        steps: [{character: "kalle"}],
    },
    {
        key: "satisfaction",
        when: (s) => s.city.rates.satisfaction != null && s.city.rates.satisfaction < 0.45,
        steps: [{character: "rita", target: "#hud-satisfaction"}, {character: "rita"}],
    },
    {
        // the good characters don't help with the dirty side of the business, these two do
        key: "opinion",
        when: (s) => (s.city.rates.public?.opinion ?? 0.5) < 0.4,
        steps: [{character: "spin"}, {character: "spin"}],
    },
    {
        key: "year",
        when: (s) => s.city.year > START_YEAR + 1,
        steps: [{character: "ada", target: "#hud-year"}],
    },
    {
        key: "lab",
        when: (s) => count(s, "tech_lab") > 0,
        steps: [{character: "ada"}, {character: "ada"}],
    },
    {
        // the policy is at the headquarters, worth knowing once there are a few people
        key: "company",
        when: (s) => (s.city.staff?.length ?? 0) >= 4,
        steps: [{character: "kalle"}],
    },
    {
        key: "hotel",
        when: (s) => s.city.objects.some((o) => o.type.startsWith("hotel")),
        steps: [{character: "mayor"}],
    },
    {
        key: "politics",
        when: (s) => politicsOpen(s.city.staff?.length ?? 0),
        steps: [{character: "kungel"}, {character: "kungel"}, {character: "rita"}],
    },
    {
        key: "scandal",
        when: (s) => (s.city.events ?? []).some((e) => e.kind === "lobby_report"),
        steps: [{character: "kungel"}, {character: "spin"}],
    },
    {
        // shown when the tenders are opened the first time
        key: "tenders",
        when: (s) => s.opened.has("tenders"),
        steps: [{character: "ada"}, {character: "ada"}],
    },
];
const TUTORIALS = [...INTRO, ...LATER];

/**
 * Runs the tutorials with the characters. Every tutorial is shown once per player, new buildings are
 * introduced when they are unlocked.
 */
export class Tutorials {
    running = false;
    opened = new Set();
    lastEnd = 0;

    /**
     * @param {Object} options
     * @param {import("./dialog.js").Dialog} options.dialog
     * @param {() => {city: Object, user: Object, stats: Object, paused: boolean}} options.state
     * @param {(key: string) => Promise} options.onSeen - Saves that the player has seen a tutorial.
     */
    constructor({dialog, state, onSeen}) {
        this.dialog = dialog;
        this.state = state;
        this.onSeen = onSeen;
        this.seen = null;
    }

    /**
     * Something was opened in the interface, some tutorials start then.
     */
    notify(what) {
        this.opened.add(what);
        this.check();
    }

    /**
     * Starts the next tutorial that is due. Has to be called when the city changed.
     */
    /**
     * Whether the first steps are behind the player. Players who knew the old welcome and run lines already
     * don't need them again.
     */
    introDone(state) {
        const veteran = this.seen.has("welcome") && state.city.lines.length > 0;
        return veteran || INTRO.every((tutorial) => this.seen.has(tutorial.key));
    }

    async check() {
        const state = this.state();
        if (this.running || state.paused || state.city == null || state.user == null) return;
        this.seen ??= new Set(state.user.tutorials ?? []);
        const context = {...state, opened: this.opened};
        // the first steps come one after another, the others with a pause in between
        const introDone = this.introDone(state);
        if (introDone && Date.now() - this.lastEnd < PAUSE_MS) return;
        const due = (tutorial) =>
            tutorial.intro
                ? tutorial.after == null || this.seen.has(tutorial.after)
                : introDone && tutorial.when(context);
        const next = TUTORIALS.find((tutorial) => !this.seen.has(tutorial.key) && due(tutorial));
        if (next != null) {
            await this.run(next.key, next.steps, next.start?.(state));
            return;
        }
        if (!introDone) return;
        const unlocked = Object.keys(BUILDINGS).filter(
            (type) =>
                BUILDINGS[type].unlock != null &&
                !this.seen.has(`unlock:${type}`) &&
                unmetConditions(unlockConditions(type), state.stats, state.city.money).length === 0,
        );
        if (unlocked.length > MAX_SINGLE_UNLOCKS) {
            const names = unlocked.map((type) => t(`buildings.${type}`)).join(", ");
            await this.run(
                unlocked.map((type) => `unlock:${type}`),
                [{character: "mayor", text: t("tutorial.unlockMany", {names})}],
            );
        } else if (unlocked.length > 0) {
            const type = unlocked[0];
            const text = t("tutorial.unlock", {building: t(`buildings.${type}`), info: t(`buildingInfo.${type}`)});
            await this.run(`unlock:${type}`, [
                {character: GUIDES[BUILDINGS[type].category], text, target: buildItem(type)},
            ]);
        }
    }

    /**
     * The tutorials the player can look at again: the ones that were shown already and the ones the game
     * has come to, in the order of the game.
     */
    available() {
        const state = this.state();
        if (state.city == null || state.user == null) return [];
        this.seen ??= new Set(state.user.tutorials ?? []);
        const context = {...state, opened: this.opened};
        const introDone = this.introDone(state);
        return TUTORIALS.filter((tutorial) => {
            if (this.seen.has(tutorial.key)) return true;
            if (tutorial.intro) return introDone || tutorial.after == null || this.seen.has(tutorial.after);
            return introDone && tutorial.when(context);
        });
    }

    /**
     * Fills the list of the tutorials to look at again. Each shows its first character.
     *
     * @param {HTMLElement} list
     * @param {() => void} onPick - Called before the tutorial starts, e.g. to close the panel.
     */
    fillList(list, onPick) {
        list.replaceChildren();
        if (this.running) {
            const busy = document.createElement("li");
            busy.className = "text-mute";
            busy.textContent = t("tutorials.busy");
            list.appendChild(busy);
        }
        for (const tutorial of this.available()) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "tutorial-entry";
            button.disabled = this.running;
            const portrait = document.createElement("img");
            portrait.src = portraitSrc(tutorial.steps[0].character);
            portrait.alt = "";
            const name = document.createElement("b");
            name.textContent = t(`tutorials.names.${tutorial.key}`);
            button.append(portrait, name);
            button.addEventListener("click", () => {
                onPick();
                this.replay(tutorial.key);
            });
            const item = document.createElement("li");
            item.appendChild(button);
            list.appendChild(item);
        }
    }

    /**
     * Shows a tutorial again. Every text waits for a click, nothing has to be done this time.
     */
    async replay(key) {
        const tutorial = TUTORIALS.find((entry) => entry.key === key);
        if (tutorial == null || this.running) return;
        this.running = true;
        for (let i = 0; i < tutorial.steps.length; i++) {
            const step = tutorial.steps[i];
            const result = await this.dialog.say({...step, until: null, text: t(`tutorial.${key}.${i + 1}`)});
            if (result === "skip") break;
        }
        this.dialog.hide();
        if (!this.seen.has(key)) {
            this.seen.add(key);
            await this.onSeen(key);
        }
        this.lastEnd = Date.now();
        this.running = false;
        this.check();
    }

    /**
     * Shows the texts of a tutorial. Skipping ends it, it doesn't come again.
     *
     * @param {string|string[]} keys - Saved as seen afterwards.
     */
    async run(keys, steps, start = null) {
        this.running = true;
        const key = Array.isArray(keys) ? null : keys;
        let skipped = false;
        for (let i = 0; i < steps.length; i++) {
            const step = steps[i];
            // steps that wait for something already done are left out
            if (step.until?.(this.state(), start)) continue;
            const result = await this.dialog.say({
                ...step,
                text: step.text ?? t(`tutorial.${key}.${i + 1}`),
                until: step.until == null ? null : () => step.until(this.state(), start),
            });
            if (result === "skip") {
                skipped = true;
                break;
            }
        }
        this.dialog.hide();
        // skipping the first steps skips all of them
        const done = Array.isArray(keys) ? keys : [keys];
        if (skipped && INTRO.some((tutorial) => tutorial.key === key))
            done.push(...INTRO.map((tutorial) => tutorial.key));
        for (const seen of new Set(done)) {
            this.seen.add(seen);
            await this.onSeen(seen);
        }
        this.lastEnd = Date.now();
        this.running = false;
        this.check();
    }
}
