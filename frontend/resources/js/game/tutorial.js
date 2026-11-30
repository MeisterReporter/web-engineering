import {BUILDINGS, START_YEAR} from "@shared/balancing.js";
import {unlockConditions, unmetConditions} from "@shared/buildings.js";
import {driveOf} from "@shared/vehicles.js";
import {t} from "../i18n.js";

// more new buildings than this at once are introduced together
const MAX_SINGLE_UNLOCKS = 2;
// who introduces the buildings of a category
const GUIDES = {transport: "kalle", destination: "mayor", city: "mayor", infrastructure: "ada"};

const count = (state, type) => state.city.objects.filter((o) => o.type === type).length;
const buildItem = (type) =>
    `#build-menu .tab[for=build-${BUILDINGS[type].category}], #build-menu [data-type="${type}"]`;

/**
 * The tutorials: `when` decides if it is time for one, the texts are shown one after another, a text with
 * `until` waits until the player has done it. Keys of the texts: tutorial.<key>.<number>.
 */
const TUTORIALS = [
    {
        key: "welcome",
        when: () => true,
        steps: [
            {character: "mayor"},
            {character: "mayor", target: "#hud-money, #hud-satisfaction, #hud-power"},
            {character: "kalle", target: buildItem("bus_stop"), until: (s) => count(s, "bus_stop") >= 2},
            {character: "kalle", target: buildItem("bus_depot"), until: (s) => count(s, "bus_depot") >= 1},
            {character: "kalle", target: "#fleet-button", until: (s) => s.city.lines.length >= 1},
            {
                character: "kalle",
                target: "#fleet-window .vehicles button.rounded",
                until: (s) => s.city.vehicles.length > 0,
            },
            {character: "kalle", target: "#fleet-window .timetable-editor"},
            {character: "mayor"},
        ],
    },
    {
        key: "events",
        when: (s) => (s.city.events ?? []).some((e) => e.kind !== "tech"),
        steps: [{character: "rita", target: "#events-button"}],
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
        key: "depot",
        when: (s) => s.city.vehicles.some((v) => v.line_id == null),
        steps: [{character: "kalle"}],
    },
    {
        key: "satisfaction",
        when: (s) => s.city.rates.satisfaction != null && s.city.rates.satisfaction < 0.45,
        steps: [{character: "rita", target: "#hud-satisfaction"}, {character: "rita"}],
    },
    {
        key: "year",
        when: (s) => s.city.year > START_YEAR + 1,
        steps: [{character: "ada", target: "#hud-year"}],
    },
    {
        // shown when the tenders are opened the first time
        key: "tenders",
        when: (s) => s.opened.has("tenders"),
        steps: [{character: "ada"}, {character: "ada"}],
    },
];

/**
 * Runs the tutorials with the characters. Every tutorial is shown once per player, new buildings are
 * introduced when they are unlocked.
 */
export class Tutorials {
    running = false;
    opened = new Set();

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
    async check() {
        const state = this.state();
        if (this.running || state.paused || state.city == null || state.user == null) return;
        this.seen ??= new Set(state.user.tutorials ?? []);
        const context = {...state, opened: this.opened};
        const next = TUTORIALS.find((tutorial) => !this.seen.has(tutorial.key) && tutorial.when(context));
        if (next != null) {
            await this.run(next.key, next.steps);
            return;
        }
        // the tutorial of the first start comes before the new buildings
        if (!this.seen.has("welcome")) return;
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
     * Shows the texts of a tutorial. Skipping ends it, it doesn't come again.
     *
     * @param {string|string[]} keys - Saved as seen afterwards.
     */
    async run(keys, steps) {
        this.running = true;
        const key = Array.isArray(keys) ? null : keys;
        for (let i = 0; i < steps.length; i++) {
            const step = steps[i];
            // steps that wait for something already done are left out
            if (step.until?.(this.state())) continue;
            const result = await this.dialog.say({
                ...step,
                text: step.text ?? t(`tutorial.${key}.${i + 1}`),
                until: step.until == null ? null : () => step.until(this.state()),
            });
            if (result === "skip") break;
        }
        this.dialog.hide();
        for (const seen of Array.isArray(keys) ? keys : [keys]) {
            this.seen.add(seen);
            await this.onSeen(seen);
        }
        this.running = false;
        this.check();
    }
}
