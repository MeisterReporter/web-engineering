import {
    BUILDINGS,
    DEMOLISH_REFUND,
    GAME_MINUTES_PER_SECOND,
    HOTEL,
    POLITICS,
    VEHICLE_REFUND,
    VEHICLES,
} from "@shared/balancing.js";
import {buildingStats, incomeFactors, unlockConditions, unmetConditions, upgradeCost} from "@shared/buildings.js";
import {accessibleBuildings, needsAccess} from "@shared/access.js";
import {politicsOpen} from "@shared/politics.js";
import {hotelRates, hotelRating, hotelReviews, isHotel} from "@shared/hotels.js";
import {isGridPart, PowerGrid} from "@shared/powergrid.js";
import {isUnderground, objectSize} from "@shared/grid.js";
import {gameMinute, intervalAt} from "@shared/timetable.js";
import {vehiclePrice} from "@shared/vehicles.js";
import {formatNumber, t} from "../i18n.js";
import {holdToConfirm} from "../components/holdbutton.js";
import {SidePanel} from "../components/panels.js";
import {conditionText} from "./buildmenu.js";
import {
    catchmentOf,
    departuresAt,
    formatTime,
    lineName,
    lineSchedule,
    routeColorVar,
    stationNames,
    waitingAt,
} from "./network.js";

const DEPARTURES = 6;
// one game day in real milliseconds, the guests write new reviews every day
const GAME_DAY_MS = (24 * 60 * 1000) / GAME_MINUTES_PER_SECOND;
// one figure per this many waiting people
const PEOPLE_PER_ICON = 2;
const MAX_ICONS = 24;
const DEPOTS = Object.fromEntries(Object.entries(VEHICLES).map(([type, vehicle]) => [vehicle.depot, type]));

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function button(label, classes, onClick = null) {
    const b = el("button", classes, label);
    b.type = "button";
    if (onClick != null) b.addEventListener("click", onClick);
    return b;
}

function distanceTo(a, b) {
    const [aw, ah] = objectSize(a.type, a.rot);
    const [bw, bh] = objectSize(b.type, b.rot);
    return [a.x + aw / 2 - (b.x + bw / 2), a.y + ah / 2 - (b.y + bh / 2)];
}

/**
 * A bar like a level meter: filled share and a text.
 */
function meter(share, text, warn = false) {
    const box = el("div", ["meter"]);
    const fill = el("div", ["meter-fill"]);
    fill.style.width = `${Math.round(Math.min(Math.max(share, 0), 1) * 100)}%`;
    fill.classList.toggle("warn", warn);
    box.append(fill, el("span", [], text));
    return box;
}

/**
 * Side panel of the selected object: values now and after the upgrade, what it does to its neighbours,
 * and depending on the building the departures and lines of a station, the vehicles in a depot or the
 * power of the city.
 */
export class ObjectPanel {
    object = null;

    /**
     * @param {HTMLElement} element
     * @param {Object} options
     * @param {(object: Object) => void} options.onUpgrade
     * @param {(object: Object) => void} options.onDemolish
     * @param {() => void} options.onClose
     * @param {(line: Object) => void} options.onOpenLine - Opens the line in the company window.
     * @param {(type: string, stop: Object) => void} options.onNewLine - Starts a new line at a stop.
     * @param {() => void} options.onOpenLab - The window of the lab, at the tech lab.
     * @param {() => void} options.onOpenCompany - The window of the company, at the headquarters.
     * @param {() => void} options.onOpenPolitics - The politics window, at the town hall.
     * @param {(method: string, url: string, body?: Object) => Promise} options.onAction
     */
    constructor(
        element,
        {onUpgrade, onDemolish, onClose, onOpenLine, onNewLine, onOpenLab, onOpenCompany, onOpenPolitics, onAction},
    ) {
        this.element = element;
        // the windows that belong to a building
        this.windows = {
            tech_lab: {label: "lab.open", open: onOpenLab},
            headquarters: {label: "company.open", open: onOpenCompany, hint: () => t("company.levels")},
            // the politicians only talk to a big enough company
            town_hall: {
                label: "politics.open",
                open: onOpenPolitics,
                locked: (city) =>
                    politicsOpen(city.staff?.length ?? 0) ? null : t("politics.closed", {count: POLITICS.minStaff}),
            },
        };
        this.onDemolish = onDemolish;
        this.onOpenLine = onOpenLine;
        this.onNewLine = onNewLine;
        this.onAction = onAction;
        // both can't be taken back, so the buttons have to be held
        holdToConfirm(element.querySelector(".upgrade"), () => onUpgrade(this.object));
        holdToConfirm(element.querySelector(".demolish"), () => onDemolish(this.object));
        element.querySelector(".close").addEventListener("click", () => onClose());
    }

    show(object, city, stats) {
        this.object = object;
        this.city = city;
        if (object == null) {
            SidePanel.close(this.element);
            return;
        }
        // it is shown again on every update, the others only close when it opens
        if (this.element.classList.contains("hidden")) SidePanel.open(this.element);

        const building = BUILDINGS[object.type];
        this.element.querySelector("img.icon").src = `/img/icons/${object.type}.png`;
        this.element.querySelector(".name").textContent =
            building.station != null ? stationNames(city.objects).get(object.id) : t(`buildings.${object.type}`);
        this.element.querySelector(".level").textContent =
            (building.station != null ? `${t(`buildings.${object.type}`)} · ` : "") +
            t("object.level", {level: object.level, max: building.maxLevel});
        this.element.querySelector(".description").textContent = t(`buildingInfo.${object.type}`);
        this.renderValues(object, building);

        this.grid = new PowerGrid(city.objects);
        const warnings = [];
        if (!this.grid.supplied(object)) warnings.push(t("object.unsupplied"));
        if (needsAccess(object.type) && !accessibleBuildings(city.objects).has(object)) {
            warnings.push(t("object.noAccess"));
        }
        if (building.powerUse > 0 && city.rates.energy?.ratio.power < 1) warnings.push(t("object.noPower"));
        if ((building.production || building.storage) && !this.grid.connected(object)) {
            warnings.push(t("object.unconnected"));
        }
        if ((building.supply || building.railSupply) && !(this.grid.networkOf.get(object)?.production > 0)) {
            warnings.push(t("object.noPlant"));
        }
        this.element.querySelector(".warning").textContent = warnings.join("\n");

        const sections = this.element.querySelector(".object-sections");
        sections.replaceChildren();
        if (building.station != null) sections.append(...this.stationSections(object));
        if (DEPOTS[object.type] != null) sections.append(this.depotSection(object));
        if (isHotel(object.type)) sections.append(this.roomSection(object), this.ratingSection(object));
        const linked = this.windows[object.type];
        if (linked != null) {
            const box = el("div", ["section"]);
            const locked = linked.locked?.(city) ?? null;
            const open = button(t(linked.label), ["outlined"], () => linked.open());
            open.disabled = locked != null;
            box.appendChild(open);
            const hint = locked ?? linked.hint?.() ?? null;
            if (hint != null) box.appendChild(el("p", ["text-mute", "hint"], hint));
            sections.append(box);
        }
        if (isGridPart(object.type)) sections.append(this.gridSection(object));
        if (building.production || building.storage || building.fuel) sections.append(this.energySection());
        const cable = city.objects.find((o) => isUnderground(o.type) && o.x === object.x && o.y === object.y);
        if (cable != null && cable !== object) sections.append(this.cableSection(cable));

        this.renderUpgrade(object, building, stats);
        // what belongs to the city stays
        this.element.querySelector(".demolish").classList.toggle("hidden", building.fixed === true);
        this.element.querySelector(".demolish span").textContent = t("object.demolish", {
            refund: formatNumber(object.spent * DEMOLISH_REFUND),
        });
    }

    /**
     * The values now and after the next upgrade side by side.
     */
    renderValues(object, building) {
        const now = buildingStats(object.type, object.level);
        const next = object.level < building.maxLevel ? buildingStats(object.type, object.level + 1) : null;
        const perMinute = (value) => t("object.perMinute", {value: formatNumber(value, 1)});
        const rows = [];
        // costs and power use are better when they stay low
        const add = (label, value, format, lowerIsBetter = false) => {
            if (!value(now) && !(next && value(next))) return;
            const better = next != null && (lowerIsBetter ? value(next) < value(now) : value(next) > value(now));
            rows.push([label, format(value(now)), next ? format(value(next)) : null, better]);
        };
        add(t("object.capacity"), (s) => s.capacity, formatNumber);
        add(
            t("object.fun"),
            (s) => s.fun,
            (v) => formatNumber(v * 100) + " %",
        );
        add(t("object.health"), (s) => s.health, formatNumber);
        add(t("object.vehicles"), (s) => s.vehicles, formatNumber);
        add(t("object.income"), (s) => s.income, perMinute);
        add(t("object.upkeep"), (s) => s.upkeep, perMinute, true);
        add(
            t("object.powerUse"),
            (s) => s.powerUse,
            (v) => t("object.mw", {value: formatNumber(v, 1)}),
            true,
        );
        add(
            t("object.production"),
            (s) => s.production,
            (v) => t("object.mw", {value: formatNumber(v)}),
        );
        add(
            t("object.storage"),
            (s) => s.storage,
            (v) => t("object.mwh", {value: formatNumber(v)}),
        );
        for (const energy of Object.keys(now.fuel)) {
            const label = `${t("object.fuel")} ${t(`energies.${energy}`)}`;
            add(
                label,
                (s) => s.fuel[energy],
                (v) => t("object.vehicleCount", {count: v}),
            );
        }

        const table = this.element.querySelector(".values");
        table.replaceChildren();
        if (next != null) {
            const head = el("tr");
            head.append(el("th"), el("th", [], t("object.now")), el("th", [], t("object.afterUpgrade")));
            table.appendChild(head);
        }
        for (const [label, value, upgraded, better] of rows) {
            const row = el("tr");
            row.append(el("td", ["text-mute"], label), el("td", [], value));
            const color = upgraded === value ? "text-mute" : better ? "text-win" : "text-lose";
            if (next != null) row.appendChild(el("td", [color], upgraded));
            table.appendChild(row);
        }
        // what the neighbours do to it
        const factor = incomeFactors(this.city.objects).get(object) ?? 1;
        if (now.income > 0 && Math.abs(factor - 1) > 0.005) {
            const row = el("tr");
            const percent = Math.round((factor - 1) * 100);
            row.append(
                el("td", ["text-mute"], t("object.neighbours")),
                el("td", [percent > 0 ? "text-win" : "text-lose"], `${percent > 0 ? "+" : ""}${percent} %`),
            );
            table.appendChild(row);
        }
    }

    renderUpgrade(object, building, stats) {
        const upgrade = this.element.querySelector(".upgrade");
        const canLevel = object.level < building.maxLevel;
        upgrade.classList.toggle("hidden", !canLevel);
        if (!canLevel) return;
        const cost = upgradeCost(object.type, object.level);
        const unmet = unmetConditions(unlockConditions(object.type, object.level + 1), stats, this.city.money);
        upgrade.querySelector("span:not(.tooltip-text)").textContent = t("object.upgrade", {cost: formatNumber(cost)});
        upgrade.disabled = unmet.length > 0 || cost > this.city.money;
        upgrade.querySelector(".tooltip-text").textContent =
            unmet.length > 0 ? [t("object.locked"), ...unmet.map((c) => "- " + conditionText(c))].join("\n") : "";
        upgrade.classList.toggle("tooltip", unmet.length > 0);
    }

    stationSections(stop) {
        const city = this.city;
        const minute = gameMinute(Date.now());
        const names = stationNames(city.objects);
        const lines = city.lines.filter((line) => line.stops.includes(stop.id));
        const type = Object.keys(VEHICLES).find((key) => VEHICLES[key].station === BUILDINGS[stop.type].station);
        const sections = [];

        // departure board like at a real station
        const board = el("div", ["section"]);
        board.appendChild(el("h3", ["font-bold"], t("station.departures")));
        const table = el("div", ["departure-board"]);
        const departures = departuresAt(city, stop.id, minute, DEPARTURES);
        if (departures.length === 0) table.appendChild(el("p", ["board-empty"], t("station.noDepartures")));
        for (const departure of departures) {
            const row = el("div", ["board-row"]);
            const badge = el("span", ["route-badge"], String(city.lines.indexOf(departure.line) + 1));
            badge.style.background = `var(${routeColorVar(city, departure.line)})`;
            const wait = (departure.minute - minute + 24 * 60) % (24 * 60);
            row.append(
                el("span", ["board-time"], formatTime(departure.minute)),
                badge,
                el("span", ["board-to"], `→ ${names.get(departure.next) ?? ""}`),
                el("span", ["board-wait"], wait === 0 ? t("station.now") : t("station.inMinutes", {minutes: wait})),
            );
            table.appendChild(row);
        }
        board.appendChild(table);
        sections.push(board);

        // people waiting now
        const waiting = waitingAt(city, stop.id, minute);
        const people = el("div", ["section"]);
        let waitingText = t("station.waiting", {count: formatNumber(waiting)});
        if (waiting === 0) waitingText = t("station.nobody");
        if (waiting === 1) waitingText = t("station.waitingOne");
        people.appendChild(el("h3", ["font-bold"], waitingText));
        const crowd = el("div", ["crowd"]);
        const icons = Math.min(Math.ceil(waiting / PEOPLE_PER_ICON), MAX_ICONS);
        for (let i = 0; i < icons; i++) {
            const icon = el("img", ["small-icon"]);
            icon.src = `/img/icons/${i % 5 === 4 ? "tourist" : "commuter"}.png`;
            icon.alt = "";
            crowd.appendChild(icon);
        }
        people.appendChild(crowd);
        const area = catchmentOf(city, stop);
        people.appendChild(
            el(
                "p",
                ["text-mute"],
                t("station.catchment", {
                    buildings: area.buildings,
                    residents: formatNumber(area.residents),
                    visitors: formatNumber(area.visitors),
                }),
            ),
        );
        sections.push(people);

        // the lines that stop here
        const lineBox = el("div", ["section"]);
        lineBox.appendChild(el("h3", ["font-bold"], t("station.lines")));
        if (lines.length === 0) lineBox.appendChild(el("p", ["text-mute"], t("station.noLines")));
        for (const line of lines) {
            const rates = city.rates.lines?.[line.id];
            const schedule = lineSchedule(city, line);
            // not a button, the pixel button style would take over the spans
            const item = el("div", ["station-line"]);
            item.setAttribute("role", "button");
            item.tabIndex = 0;
            const badge = el("span", ["route-badge"], String(city.lines.indexOf(line) + 1));
            badge.style.background = `var(${routeColorVar(city, line)})`;
            const info = el("span", ["grow"], lineName(city, line));
            const details = [];
            if (schedule != null) {
                details.push(t("station.every", {minutes: intervalAt(schedule.timetable, minute)}));
            }
            if (rates?.satisfaction != null) details.push(`${formatNumber(rates.satisfaction * 100)} %`);
            item.append(badge, info, el("span", ["text-mute"], details.join(" · ")));
            item.addEventListener("click", () => this.onOpenLine(line));
            lineBox.appendChild(item);
        }
        lineBox.appendChild(
            button(t("station.newLine"), ["outlined", "small"], () => this.onNewLine(type, this.object)),
        );
        sections.push(lineBox);
        return sections;
    }

    depotSection(depot) {
        const city = this.city;
        const type = DEPOTS[depot.type];
        const box = el("div", ["section"]);
        const slots = city.objects
            .filter((o) => o.type === depot.type)
            .reduce((sum, o) => sum + buildingStats(o.type, o.level).vehicles, 0);
        const all = city.vehicles.filter((v) => v.type === type);
        box.appendChild(el("h3", ["font-bold"], t("depot.title")));
        box.appendChild(
            meter(all.length / Math.max(slots, 1), t("depot.slots", {used: all.length, slots}), all.length >= slots),
        );
        const stored = all.filter((v) => v.line_id == null);
        box.appendChild(el("h4", ["font-bold"], t("depot.stored", {count: stored.length})));
        if (stored.length === 0) box.appendChild(el("p", ["text-mute"], t("depot.empty")));
        const lines = city.lines.filter((line) => line.type === type);
        for (const vehicle of stored) {
            const row = el("div", ["depot-row"]);
            const cars = type === "train" ? ` (${t("fleet.cars", {count: vehicle.cars})})` : "";
            row.appendChild(el("span", ["grow"], vehicle.design.name + cars));
            const select = el("select", ["small"]);
            select.appendChild(el("option", [], t("depot.chooseLine")));
            for (const line of lines) {
                const option = el("option", [], lineName(city, line));
                option.value = line.id;
                select.appendChild(option);
            }
            select.disabled = lines.length === 0;
            select.addEventListener("change", () => {
                if (select.value !== "")
                    this.onAction("PATCH", `/city/vehicles/${vehicle.id}`, {line: Number(select.value)});
            });
            const refund = formatNumber(vehicle.cost * VEHICLE_REFUND);
            row.append(
                select,
                holdToConfirm(button(t("depot.sell", {refund}), ["outlined", "small", "danger"]), () =>
                    this.onAction("DELETE", `/city/vehicles/${vehicle.id}`),
                ),
            );
            box.appendChild(row);
        }
        if (stored.length > 0) {
            const value = stored.reduce((sum, v) => sum + vehiclePrice(v.design, v.cars), 0);
            box.appendChild(el("p", ["text-mute"], t("depot.value", {value: formatNumber(value)})));
        }
        return box;
    }

    /**
     * The grid the object belongs to and what its substation reaches.
     */
    gridSection(object) {
        const network = this.grid.networkOf.get(object);
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("grid.title")));
        box.appendChild(
            el(
                "p",
                [],
                t("grid.network", {
                    production: formatNumber(network.production),
                    storage: formatNumber(network.storage),
                    parts: network.parts.length,
                }),
            ),
        );
        const stats = buildingStats(object.type, object.level);
        if (stats.supply > 0) {
            const reached = this.city.objects.filter(
                (o) => BUILDINGS[o.type].powerUse > 0 && Math.hypot(...distanceTo(o, object)) <= stats.supply,
            ).length;
            box.appendChild(
                el("p", ["text-mute"], t("grid.reach", {radius: formatNumber(stats.supply), count: reached})),
            );
        }
        if (stats.railSupply > 0) {
            box.appendChild(el("p", ["text-mute"], t("grid.railReach", {radius: formatNumber(stats.railSupply)})));
        }
        return box;
    }

    /**
     * The rooms of a hotel: how many are taken and what a night costs, the prices can be changed.
     */
    roomSection(object) {
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("hotel.rooms")));
        const rates = hotelRates(object, this.city.service?.[object.id]);
        const form = el("form", ["room-prices"]);
        const inputs = {};
        for (const room of rates.rooms) {
            const row = el("div", ["room-row"]);
            const input = el("input", ["small"]);
            input.type = "number";
            input.min = String(HOTEL.minPrice);
            input.max = String(HOTEL.maxPrice);
            input.step = "5";
            input.value = String(room.price);
            input.setAttribute("aria-label", t(`hotel.room.${room.type}`));
            inputs[room.type] = input;
            row.append(
                el("b", [], t("hotel.roomCount", {count: room.count, name: t(`hotel.room.${room.type}`)})),
                meter(room.taken, t("hotel.taken", {share: formatNumber(room.taken * 100)}), room.taken < 0.3),
                el("span", ["text-mute"], t("hotel.fair", {price: formatNumber(room.fair)})),
                input,
            );
            form.appendChild(row);
        }
        const save = el("button", ["outlined", "small"], t("hotel.savePrices"));
        save.type = "submit";
        form.appendChild(save);
        form.addEventListener("submit", (e) => {
            e.preventDefault();
            const prices = Object.fromEntries(
                Object.entries(inputs).map(([room, input]) => [room, Math.round(Number(input.value))]),
            );
            this.onAction("PATCH", `/city/objects/${object.id}/settings`, {prices});
        });
        box.append(form, el("p", ["text-mute"], t("hotel.income", {income: formatNumber(rates.income, 1)})));
        return box;
    }

    /**
     * Stars of a hotel, what they come from and what the guests write.
     */
    ratingSection(object) {
        const box = el("div", ["section"]);
        const rating = hotelRating(object, this.city.service?.[object.id]);
        const full = Math.round(rating.stars);
        box.appendChild(
            el(
                "h3",
                ["font-bold"],
                `${t("hotel.rating")} ${"★".repeat(full)}${"☆".repeat(5 - full)} ${formatNumber(rating.stars, 1)}`,
            ),
        );
        for (const key of ["friendliness", "cleanliness", "value"]) {
            box.appendChild(meter(rating[key], t(`hotel.${key}`), rating[key] < 0.4));
        }
        const day = Math.floor(Date.now() / GAME_DAY_MS);
        const names = t("hotel.guests").split("|");
        for (const review of hotelReviews(object, rating, day)) {
            const item = el("div", ["review"]);
            item.append(
                el(
                    "b",
                    [],
                    `${"★".repeat(review.stars)}${"☆".repeat(5 - review.stars)} ${names[review.guest % names.length]}`,
                ),
                el("p", ["text-mute"], t(`hotel.review.${review.topic}.${review.good ? "good" : "bad"}`)),
            );
            box.appendChild(item);
        }
        return box;
    }

    /**
     * A cable in the ground under a road or rail, it can be taken out without the road.
     */
    cableSection(cable) {
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("grid.cableBelow")));
        box.appendChild(
            holdToConfirm(button(t("grid.removeCable"), ["outlined", "small", "danger"]), () => this.onDemolish(cable)),
        );
        return box;
    }

    energySection() {
        const energy = this.city.rates.energy;
        const box = el("div", ["section"]);
        box.appendChild(el("h3", ["font-bold"], t("energy.title")));
        if (energy == null) return box;
        const {power, fuel} = energy;
        box.appendChild(el("p", [], t("energy.power")));
        box.appendChild(
            meter(
                power.demand / Math.max(power.usable, 1),
                t("energy.powerUse", {demand: formatNumber(power.demand), usable: formatNumber(power.usable)}),
                power.demand > power.usable,
            ),
        );
        box.appendChild(
            el(
                "p",
                ["text-mute"],
                t("energy.renewable", {renewable: formatNumber(power.renewable), storage: formatNumber(power.storage)}),
            ),
        );
        for (const [key, value] of Object.entries(fuel)) {
            if (value.supply === 0 && value.demand === 0) continue;
            box.appendChild(el("p", [], t(`energies.${key}`)));
            box.appendChild(
                meter(
                    value.demand / Math.max(value.supply, 1),
                    t("energy.fuelUse", {demand: value.demand, supply: value.supply}),
                    value.demand > value.supply,
                ),
            );
        }
        return box;
    }
}
