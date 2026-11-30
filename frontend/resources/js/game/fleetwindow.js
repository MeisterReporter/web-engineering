import {DRIVES, MANUFACTURERS, START_YEAR, VEHICLES} from "@shared/balancing.js";
import {effectFactor} from "@shared/effects.js";
import {gameYear} from "@shared/era.js";
import {freeDepotSlots} from "@shared/lines.js";
import {PowerGrid} from "@shared/powergrid.js";
import {gameMinute} from "@shared/timetable.js";
import {
    clampCars,
    defaultColors,
    designAvailable,
    designDrive,
    vehicleCapacity,
    vehiclePrice,
} from "@shared/vehicles.js";
import {api} from "../api.js";
import {formatNumber, t} from "../i18n.js";
import {SidePanel} from "../components/panels.js";
import {holdToConfirm} from "../components/holdbutton.js";
import {drawLogo} from "./vehiclemodel.js";
import {efficiencyItem, TenderEditor} from "./tendereditor.js";
import {classicTimetable, networkPlan, routeStrip, timetableEditor} from "./lineplans.js";
import {routeColorVar, stationNames} from "./network.js";
import {LabView} from "./labview.js";
import {unitCost} from "@shared/research.js";

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function button(label, classes, onClick = null) {
    const b = el("button", classes);
    if (classes.includes("rounded")) {
        b.appendChild(el("span", [], label));
    } else {
        b.textContent = label;
    }
    b.type = "button";
    if (onClick != null) b.addEventListener("click", onClick);
    return b;
}

const UPCOMING = 4;
// new catalog vehicles get a badge for this many years
const NEW_YEARS = 3;

function numberInput(value, min, max, step = 1) {
    const input = el("input", ["small"]);
    input.type = "number";
    Object.assign(input, {value, min, max, step});
    return input;
}

/**
 * Window of the transport company: lines with timetable, prices and vehicles, the vehicle market,
 * tenders and the company with its logo.
 */
export class FleetWindow {
    selectedLine = null;
    customizing = null;
    designs = [];
    tenders = [];

    /**
     * @param {HTMLElement} element
     * @param {Object} options
     * @param {import("./vehiclepreview.js").VehiclePreview} options.preview
     * @param {(method: string, url: string, body?: Object) => Promise} options.onAction - City actions.
     * @param {(type: string) => void} options.onNewLine
     * @param {(line: Object) => void} options.onEditStops - The stops are chosen again on the map.
     * @param {(user: Object) => void} options.onUser - Called after company or logo changed.
     * @param {(message: string, type?: string) => void} options.toast
     */
    constructor(element, {preview, onAction, onNewLine, onEditStops, onUser, onDesign, toast}) {
        this.element = element;
        this.labView = new LabView(element.querySelector("#fleet-lab"), {
            onAction,
            onDesign,
            onMarket: () => this.open("market"),
        });
        this.preview = preview;
        this.onAction = onAction;
        this.onEditStops = onEditStops;
        this.onUser = onUser;
        this.toast = toast;

        element.querySelectorAll(".new-line button").forEach((b) => {
            b.addEventListener("click", () => onNewLine(b.attributes.getNamedItem("vehicle")?.value ?? "bus"));
        });
        element.addEventListener("panel-open", () => this.load());

        this.createTenderEditor();
        this.createCompany();
    }

    /**
     * Opens the window on a tab: lines, network, market, tenders or company.
     */
    open(tab = "lines") {
        SidePanel.open(this.element);
        this.element.querySelector(`.tabs .tab[for=fleet-${tab}]`).click();
    }

    year() {
        return gameYear(this.city.founded, Date.now());
    }

    /** The manufacturer, for own designs of the lab the company. */
    makerName(design) {
        return (
            design.makerName ??
            MANUFACTURERS[design.manufacturer]?.name ??
            this.user?.company ??
            this.user?.username ??
            ""
        );
    }

    /**
     * Ordered vehicles on their way, with a bar until they arrive.
     *
     * @param {number|null} lineId - Only the orders of this line, null for all.
     */
    orderList(lineId = null) {
        const orders = (this.city.orders ?? []).filter((o) => lineId == null || o.line_id === lineId);
        const box = el("div", ["orders", "flex", "flex-col", "gap-2"]);
        if (orders.length === 0) return box;
        box.appendChild(el("h4", ["font-bold"], t("orders.title", {count: orders.length})));
        const now = Date.now();
        for (const order of orders) {
            const row = el("div", ["order-row"]);
            const line = this.city.lines.find((l) => l.id === order.line_id);
            const share = Math.min(Math.max((now - order.ordered_at) / (order.ready_at - order.ordered_at), 0), 1);
            const bar = el("div", ["progress"]);
            const fill = el("div", ["fill"]);
            fill.style.width = `${Math.floor(share * 20) * 5}%`;
            bar.appendChild(fill);
            const waiting = order.ready_at <= now;
            row.append(
                el("b", [], order.design?.name ?? ""),
                el("span", ["text-mute"], line != null ? this.lineName(line) : t("orders.depot")),
                bar,
                el(
                    "span",
                    [waiting ? "text-lose" : "text-bus"],
                    waiting
                        ? t("orders.waitingMoney", {price: formatNumber(order.price)})
                        : t("orders.arrives", {
                              minutes: Math.max(Math.ceil((order.ready_at - now) / 60000), 1),
                              price: formatNumber(order.price),
                          }),
                ),
            );
            box.appendChild(row);
        }
        return box;
    }

    /**
     * Price of a vehicle with the subsidies of the running events.
     */
    buyPrice(design, cars = undefined) {
        const carShare = vehiclePrice(design, cars) / design.price;
        // designs of other companies cost their price, own designs what building the next one costs
        if (design.makerName != null) return Math.round(design.marketPrice * carShare);
        if (design.own) return Math.round(unitCost(design, design.produced) * carShare);
        const factor = effectFactor(this.city.effects, "vehiclePrice", {type: design.type, drive: designDrive(design)});
        return Math.round(vehiclePrice(design, cars) * factor);
    }

    async load() {
        // the editor needs the models, they are loaded when the window opens the first time
        if (this.tenderEditor.wish == null) this.tenderEditor.reset("bus");
        try {
            [this.designs, this.tenders, this.city.lab] = await Promise.all([
                api("GET", "/fleet/designs"),
                api("GET", "/fleet/tenders"),
                api("GET", "/city/lab"),
            ]);
        } catch (e) {
            this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
        }
        this.render();
    }

    /**
     * Has to be called when the city or the user changed.
     */
    update(city, user) {
        this.city = city;
        this.user = user;
        if (!this.element.classList.contains("hidden")) this.render();
    }

    render() {
        if (this.city == null) return;
        if (this.selectedLine != null && !this.city.lines.some((l) => l.id === this.selectedLine)) {
            this.selectedLine = null;
        }
        this.renderLines();
        this.renderNetwork();
        this.renderMarket();
        this.renderTenders();
        this.renderCompany();
        this.labView.render(this.city);
    }

    // ---------------------------------------------------------------- lines

    lineName(line) {
        return t("fleet.lineName", {number: this.city.lines.indexOf(line) + 1, type: t(`vehicles.${line.type}`)});
    }

    renderLines() {
        const list = this.element.querySelector(".line-list");
        list.replaceChildren();
        if (this.city.lines.length === 0) list.appendChild(el("li", ["text-mute"], t("lines.empty")));
        for (const line of this.city.lines) {
            const item = el("li", ["line-item", line.type]);
            item.classList.toggle("active", line.id === this.selectedLine);
            const badge = el("span", ["route-badge"], String(this.city.lines.indexOf(line) + 1));
            badge.style.background = `var(${routeColorVar(this.city, line)})`;
            const icon = el("img", ["small-icon"]);
            icon.src = `/img/icons/${line.type}.png`;
            icon.alt = "";
            const count = this.city.vehicles.filter((v) => v.line_id === line.id).length;
            const satisfaction = this.city.rates.lines?.[line.id]?.satisfaction;
            const text = el("div", ["grow"]);
            text.append(
                el("div", [], this.lineName(line)),
                el(
                    "small",
                    ["text-mute"],
                    [
                        t("fleet.vehicleCount", {count}),
                        satisfaction != null ? `${formatNumber(satisfaction * 100)} %` : null,
                    ]
                        .filter(Boolean)
                        .join(" · "),
                ),
            );
            item.append(badge, icon, text);
            item.addEventListener("click", () => {
                this.selectedLine = line.id;
                this.customizing = null;
                this.render();
            });
            list.appendChild(item);
        }
        this.renderLineDetail();
    }

    renderLineDetail() {
        const detail = this.element.querySelector(".line-detail");
        detail.replaceChildren();
        const line = this.city.lines.find((l) => l.id === this.selectedLine);
        if (line == null) {
            detail.appendChild(el("p", ["text-mute"], t("fleet.pickLine")));
            return;
        }
        const names = stationNames(this.city.objects);
        const vehicles = this.city.vehicles.filter((v) => v.line_id === line.id);
        const rates = this.city.rates.lines?.[line.id] ?? {riders: 0, income: 0, upkeep: 0, satisfaction: null};

        const header = el("div", ["line-header"]);
        const badge = el("span", ["route-badge", "big"], String(this.city.lines.indexOf(line) + 1));
        badge.style.background = `var(${routeColorVar(this.city, line)})`;
        header.append(
            badge,
            el("h3", ["font-bold", "grow"], this.lineName(line)),
            button(t("plan.editStops"), ["outlined", "small"], () => this.onEditStops(line)),
            holdToConfirm(button(t("lines.delete"), ["outlined", "small", "danger"]), () =>
                this.onAction("DELETE", `/city/lines/${line.id}`),
            ),
        );
        detail.appendChild(header);
        if (rates.standing > 0) {
            const grid = new PowerGrid(this.city.objects);
            const problem = vehicles.map((v) => grid.problem(this.city.objects, line, v.design)).find((p) => p != null);
            const text =
                t("grid.standing", {count: rates.standing}) + (problem ? ` – ${t(`grid.problem.${problem}`)}` : "");
            detail.appendChild(el("p", ["text-lose"], text));
        }

        // the numbers of the line as cards
        const cards = el("div", ["kpi-cards"]);
        const card = (label, value, extra = null) => {
            const box = el("div", ["kpi"]);
            box.append(el("small", ["text-mute"], label), el("b", [], value));
            if (extra != null) box.appendChild(extra);
            return box;
        };
        const profit = rates.income - rates.upkeep;
        const satisfaction = el("div", ["meter", "small"]);
        const fill = el("div", ["meter-fill"]);
        fill.style.width = `${Math.round((rates.satisfaction ?? 0) * 100)}%`;
        fill.classList.toggle("warn", (rates.satisfaction ?? 1) < 0.4);
        satisfaction.appendChild(fill);
        const profitCard = card(t("plan.profit"), t("object.perMinute", {value: formatNumber(profit, 1)}));
        profitCard.classList.add(profit >= 0 ? "good" : "bad");
        cards.append(
            card(t("plan.riders"), formatNumber(rates.riders)),
            card(t("plan.tourists"), formatNumber(rates.tourists ?? 0)),
            card(t("object.income"), t("object.perMinute", {value: formatNumber(rates.income, 1)})),
            card(t("object.upkeep"), t("object.perMinute", {value: formatNumber(rates.upkeep, 1)})),
            profitCard,
            card(
                t("plan.satisfaction"),
                rates.satisfaction == null ? "–" : `${formatNumber(rates.satisfaction * 100)} %`,
                satisfaction,
            ),
        );
        detail.appendChild(cards);

        detail.appendChild(el("h4", ["font-bold"], t("plan.route")));
        detail.appendChild(routeStrip(this.city, line, names));

        // ticket price with the normal price as hint
        const range = VEHICLES[line.type].ticketPrice;
        const priceRow = el("label", ["slider-row"]);
        const priceValue = el("b", [], t("fleet.priceTag", {price: formatNumber(line.price ?? range.default, 2)}));
        const price = el("input");
        price.type = "range";
        Object.assign(price, {min: range.min, max: range.max, step: 0.1, value: line.price ?? range.default});
        price.addEventListener("input", () => {
            priceValue.textContent = t("fleet.priceTag", {price: formatNumber(Number(price.value), 2)});
        });
        price.addEventListener("change", () =>
            this.onAction("PATCH", `/city/lines/${line.id}`, {price: Number(price.value)}),
        );
        const priceHead = el("div", ["flex", "justify-between", "gap-2"]);
        priceHead.append(el("span", [], t("fleet.price")), priceValue);
        priceRow.append(
            priceHead,
            price,
            el("small", ["text-mute"], t("plan.normalPrice", {price: formatNumber(range.default, 2)})),
        );
        detail.appendChild(priceRow);

        detail.appendChild(el("h4", ["font-bold"], t("fleet.timetable")));
        detail.appendChild(el("p", ["text-mute", "hint"], t("plan.timetableHint")));
        detail.appendChild(
            timetableEditor(line, (rows) => this.onAction("PATCH", `/city/lines/${line.id}`, {timetable: rows})),
        );

        // printed timetable from the current hour on, the arrows go through the day
        const sheet = el("div", ["flex", "flex-col", "gap-2"]);
        const drawSheet = () => {
            sheet.replaceChildren();
            const nav = el("div", ["flex", "items-center", "gap-2"]);
            nav.append(
                button("◀", ["outlined", "small"], () => {
                    this.sheetHour = (this.sheetHour + 23) % 24;
                    drawSheet();
                }),
                el("span", [], t("plan.from", {hour: String(this.sheetHour).padStart(2, "0")})),
                button("▶", ["outlined", "small"], () => {
                    this.sheetHour = (this.sheetHour + 1) % 24;
                    drawSheet();
                }),
            );
            sheet.append(nav, classicTimetable(this.city, line, names, this.sheetHour * 60));
        };
        this.sheetHour ??= Math.floor(gameMinute(Date.now()) / 60);
        drawSheet();
        detail.appendChild(el("h4", ["font-bold"], t("plan.sheet")));
        detail.appendChild(sheet);

        detail.appendChild(this.renderVehicles(line, vehicles));
    }

    renderVehicles(line, vehicles) {
        const box = el("div", ["vehicles", "flex", "flex-col", "gap-2"]);
        box.appendChild(el("h4", ["font-bold"], t("fleet.vehicles")));
        box.appendChild(this.orderList(line.id));
        const grid = el("div", ["vehicle-cards"]);
        for (const vehicle of vehicles) {
            const card = el("div", ["vehicle-card"]);
            const image = el("img", ["preview"]);
            image.src = this.preview.image(vehicle, this.user?.logo ?? null);
            image.alt = vehicle.design.name;
            const cars = line.type === "train" ? ` (${t("fleet.cars", {count: vehicle.cars})})` : "";
            const actions = el("div", ["flex", "flex-wrap", "gap-2"]);
            actions.append(
                button(t("fleet.customize"), ["outlined", "small"], () => {
                    this.customizing = this.customizing === vehicle.id ? null : vehicle.id;
                    this.renderLineDetail();
                }),
                button(t("plan.store"), ["outlined", "small"], () =>
                    this.onAction("PATCH", `/city/vehicles/${vehicle.id}`, {line: null}),
                ),
                holdToConfirm(button(t("lines.sellVehicle"), ["outlined", "small", "danger"]), () =>
                    this.onAction("DELETE", `/city/vehicles/${vehicle.id}`),
                ),
            );
            card.append(image, el("b", [], vehicle.design.name + cars), actions);
            grid.appendChild(card);
        }
        box.appendChild(grid);
        const editing = vehicles.find((v) => v.id === this.customizing);
        if (editing != null) box.appendChild(this.renderCustomize(line, editing, vehicles));

        // vehicles waiting in the depot can come back without buying new ones
        const stored = this.city.vehicles.filter((v) => v.type === line.type && v.line_id == null);
        if (stored.length > 0) {
            box.appendChild(el("h4", ["font-bold"], t("plan.inDepot", {count: stored.length})));
            for (const vehicle of stored) {
                const row = el("div", ["depot-row"]);
                const cars = line.type === "train" ? ` (${t("fleet.cars", {count: vehicle.cars})})` : "";
                row.append(
                    el("span", ["grow"], vehicle.design.name + cars),
                    button(t("plan.takeOut"), ["outlined", "small"], () =>
                        this.onAction("PATCH", `/city/vehicles/${vehicle.id}`, {line: line.id}),
                    ),
                );
                box.appendChild(row);
            }
        }
        const free = freeDepotSlots(this.city.objects, this.city.vehicles, line.type);
        const buy = button(t("fleet.buy"), ["rounded", "bus"], () => this.open("market"));
        buy.disabled = free <= 0;
        box.appendChild(buy);
        if (free <= 0) box.appendChild(el("p", ["text-lose"], t("errors.no_depot_space")));
        return box;
    }

    renderNetwork() {
        const box = this.element.querySelector(".network");
        box.replaceChildren();
        if (this.city.lines.length === 0) {
            box.appendChild(el("p", ["text-mute"], t("lines.empty")));
            return;
        }
        const names = stationNames(this.city.objects);
        box.appendChild(el("p", ["text-mute", "hint"], t("plan.networkHint")));
        box.appendChild(networkPlan(this.city, names));
        const legend = el("div", ["flex", "flex-wrap", "gap-4"]);
        for (const line of this.city.lines) {
            const badge = el("span", ["route-badge"], String(this.city.lines.indexOf(line) + 1));
            badge.style.background = `var(${routeColorVar(this.city, line)})`;
            const entry = el("span", ["flex", "items-center", "gap-2"]);
            entry.append(badge, el("span", [], this.lineName(line)));
            legend.appendChild(entry);
        }
        box.appendChild(legend);
        box.appendChild(el("h4", ["font-bold"], t("plan.allTimetables")));
        const minute = gameMinute(Date.now());
        const sheets = el("div", ["timetable-book"]);
        for (const line of this.city.lines) sheets.appendChild(classicTimetable(this.city, line, names, minute, 6));
        box.appendChild(sheets);
    }

    renderCustomize(line, vehicle, vehicles) {
        const box = el("div", ["customize"]);
        const draft = {...vehicle, colors: [...vehicle.colors]};
        const image = el("img", ["preview"]);
        const redraw = () => {
            image.src = this.preview.image(draft, this.user?.logo ?? null);
        };
        const colors = el("div", ["flex", "gap-2", "items-center"]);
        draft.colors.forEach((color, i) => {
            const input = el("input", ["color"]);
            input.type = "color";
            input.value = color;
            input.title = t(`fleet.slot${i + 1}`);
            input.addEventListener("input", () => {
                draft.colors[i] = input.value;
                redraw();
            });
            colors.appendChild(input);
        });
        colors.appendChild(
            button(t("fleet.resetColors"), ["outlined", "small"], () => {
                draft.colors = defaultColors(vehicle.design);
                colors.querySelectorAll("input").forEach((input, i) => (input.value = draft.colors[i]));
                redraw();
            }),
        );

        const logo = el("label", ["form-row"]);
        const logoBox = el("input");
        logoBox.type = "checkbox";
        logoBox.checked = vehicle.show_logo;
        logoBox.addEventListener("change", () => {
            draft.show_logo = logoBox.checked;
            redraw();
        });
        logo.append(logoBox, el("span", [], t("fleet.showLogo")));

        const all = el("label", ["form-row"]);
        const allBox = el("input");
        allBox.type = "checkbox";
        all.append(allBox, el("span", [], t("fleet.applyAll")));

        box.append(image, colors, logo);
        let cars = null;
        if (line.type === "train") {
            const {min, max} = VEHICLES.train.cars;
            cars = numberInput(vehicle.cars, min, max);
            const price = el("span", ["text-mute"]);
            const updatePrice = () => {
                const difference =
                    this.buyPrice(vehicle.design, clampCars(vehicle.design, cars.value)) -
                    this.buyPrice(vehicle.design, vehicle.cars);
                price.textContent = t("fleet.carsCost", {cost: formatNumber(difference)});
            };
            cars.addEventListener("input", updatePrice);
            updatePrice();
            const row = el("label", ["form-row"], t("fleet.carCount"));
            row.append(cars, price);
            box.appendChild(row);
        }
        box.append(
            all,
            button(t("fleet.save"), ["rounded", "train"], async () => {
                const targets = allBox.checked ? vehicles : [vehicle];
                for (const target of targets) {
                    const body = {colors: draft.colors, showLogo: draft.show_logo};
                    if (cars != null && target.id === vehicle.id) body.cars = Number(cars.value);
                    await this.onAction("PATCH", `/city/vehicles/${target.id}`, body);
                }
                this.customizing = null;
                this.renderLineDetail();
            }),
        );
        redraw();
        return box;
    }

    // ---------------------------------------------------------------- market

    designStats(design, cars) {
        const drive = designDrive(design);
        return [
            el("li", ["font-bold"], t(`drives.${design.type}.${drive}`)),
            el("li", [], t("fleet.capacity", {value: vehicleCapacity(design, cars)})),
            el("li", [], t("fleet.speed", {value: design.maxSpeed})),
            el(
                "li",
                [],
                t("fleet.consumption", {
                    value: formatNumber(design.consumption, 2),
                    unit: t(`units.${DRIVES[design.type][drive].energy}`),
                }),
            ),
            efficiencyItem(design, cars, this.year()),
        ];
    }

    designCard(design, vehicle, actions) {
        const card = el("div", ["design-card"]);
        const image = el("img", ["preview"]);
        image.src = this.preview.image(vehicle, null);
        image.alt = design.name;
        const title = el("div", ["font-bold"], design.name);
        const maker = el("div", ["text-mute"], this.makerName(design));
        const stats = el("ul", ["stats"]);
        stats.append(...this.designStats(design, vehicle.cars));
        stats.title = t(`driveHints.${design.type}.${designDrive(design)}`);
        card.append(image, title, maker, stats, ...actions);
        return card;
    }

    renderMarket() {
        const market = this.element.querySelector(".market");
        market.replaceChildren();
        const line = this.city.lines.find((l) => l.id === this.selectedLine);
        // the line the vehicles are bought for, chosen right here
        const target = el("label", ["market-target"]);
        const select = el("select", ["small"]);
        const none = el("option", [], t("fleet.allVehicles"));
        none.value = "";
        select.appendChild(none);
        for (const option of this.city.lines) {
            const item = el("option", [], this.lineName(option));
            item.value = option.id;
            item.selected = option === line;
            select.appendChild(item);
        }
        select.addEventListener("change", () => {
            this.selectedLine = select.value === "" ? null : Number(select.value);
            this.render();
        });
        target.append(el("span", [], t("fleet.buyForLine")), select);
        market.append(target, el("p", ["text-mute", "hint"], line == null ? t("fleet.marketHint") : t("orders.hint")));
        market.appendChild(this.orderList());
        const grid = el("div", ["design-grid"]);
        const year = this.year();
        const designs = this.designs.filter((d) => line == null || d.type === line.type);
        for (const design of designs.filter((d) => designAvailable(d, year))) {
            const vehicle = {
                design,
                cars: VEHICLES[design.type].cars.min,
                colors: defaultColors(design),
                show_logo: false,
            };
            const actions = [];
            const cost = this.buyPrice(design);
            let tag = t("fleet.priceTag", {price: formatNumber(cost)});
            // only subsidies make a bought vehicle cheaper, own ones are cheaper anyway
            const subsidized = !design.own && cost < vehiclePrice(design);
            if (subsidized) tag += ` (${t("fleet.subsidized")})`;
            actions.push(el("div", [subsidized ? "text-win" : "text-bus"], tag));
            if (design.makerName != null) {
                actions.push(el("div", ["text-win"], t("orders.offerOf", {maker: design.makerName})));
            } else if (design.own) {
                actions.push(el("div", ["text-win"], t("fleet.ownProduction", {count: design.produced})));
            } else if (design.id.startsWith("custom:")) actions.push(el("div", ["text-win"], t("fleet.ownDesign")));
            else if ((design.year ?? 0) > year - NEW_YEARS) actions.push(el("div", ["text-win"], t("fleet.isNew")));
            if (line != null) {
                const buy = button(t("fleet.buyFor"), ["rounded", "bus"], async () => {
                    await this.onAction("POST", `/city/lines/${line.id}/vehicles`, {design: design.id});
                    this.open("lines");
                });
                buy.disabled =
                    freeDepotSlots(this.city.objects, this.city.vehicles, line.type) <= 0 || cost > this.city.money;
                actions.push(buy);
            }
            grid.appendChild(this.designCard(design, vehicle, actions));
        }
        market.appendChild(grid);

        // what the manufacturers bring next
        const availableFrom = (design) => Math.max(design.year ?? 0, DRIVES[design.type][designDrive(design)].year);
        const upcoming = designs
            .filter((d) => !designAvailable(d, year))
            .sort((a, b) => availableFrom(a) - availableFrom(b))
            .slice(0, UPCOMING);
        if (upcoming.length > 0) {
            market.appendChild(el("h4", ["font-bold"], t("fleet.upcoming")));
            const list = el("ul", ["upcoming"]);
            for (const design of upcoming) {
                const values = {
                    name: design.name,
                    maker: this.makerName(design),
                    year: availableFrom(design),
                };
                list.appendChild(el("li", ["text-mute"], t("fleet.upcomingItem", values)));
            }
            market.appendChild(list);
        }
    }

    // ---------------------------------------------------------------- tenders

    createTenderEditor() {
        const form = this.element.querySelector("form[name=tender]");
        const send = async (type, wishes) => {
            try {
                await api("POST", "/fleet/tenders", {type, wishes});
                this.toast(t("fleet.tenderSent"), "success");
                await this.onAction("GET", "/city");
                await this.load();
            } catch (err) {
                this.toast(t(`errors.${err.code ?? "server_error"}`), "error");
            }
        };
        this.tenderEditor = new TenderEditor(form, send, () => (this.city == null ? START_YEAR : this.year()));
    }

    renderTenders() {
        const list = this.element.querySelector(".tender-list");
        list.replaceChildren();
        if (this.tenders.length === 0) list.appendChild(el("p", ["text-mute"], t("fleet.noTenders")));
        for (const tender of this.tenders) {
            const item = el("div", ["tender"]);
            const w = tender.wishes;
            item.appendChild(
                el(
                    "div",
                    ["font-bold"],
                    t("fleet.tenderTitle", {
                        type: t(`vehicles.${tender.type}`),
                        drive: t(`drives.${tender.type}.${w.drive ?? VEHICLES[tender.type].defaultDrive}`),
                        capacity:
                            w.layout != null ? vehicleCapacity({type: tender.type, layout: w.layout}) : w.capacity,
                        speed: w.maxSpeed,
                        price: formatNumber(w.price),
                    }),
                ),
            );
            if (tender.offers == null) {
                const seconds = Math.max(Math.ceil((tender.ready_at - Date.now()) / 1000), 0);
                item.appendChild(el("p", ["text-mute"], t("fleet.tenderWaiting", {seconds})));
                // count down every second, load the offers when they are ready
                clearTimeout(this.tenderTimer);
                this.tenderTimer = setTimeout(() => (seconds > 0 ? this.renderTenders() : this.load()), 1000);
            } else {
                const grid = el("div", ["design-grid"]);
                tender.offers.forEach((offer, index) => {
                    const vehicle = {design: offer, cars: VEHICLES[offer.type].cars.min, colors: defaultColors(offer)};
                    const actions = [
                        el("div", ["text-bus"], t("fleet.priceTag", {price: formatNumber(offer.price)})),
                        button(t("fleet.inspect"), ["outlined", "small"], () => this.tenderEditor.showOffer(offer)),
                    ];
                    if (tender.accepted == null) {
                        actions.push(
                            button(t("fleet.accept"), ["rounded", "train"], async () => {
                                try {
                                    await api("POST", `/fleet/tenders/${tender.id}/accept`, {offer: index});
                                    this.toast(t("fleet.accepted", {name: offer.name}), "success");
                                    await this.load();
                                } catch (err) {
                                    this.toast(t(`errors.${err.code ?? "server_error"}`), "error");
                                }
                            }),
                        );
                    } else if (tender.accepted === index) {
                        actions.push(el("div", ["text-win"], t("fleet.isAccepted")));
                    }
                    grid.appendChild(this.designCard(offer, vehicle, actions));
                });
                item.appendChild(grid);
            }
            list.appendChild(item);
        }
    }

    // ---------------------------------------------------------------- company

    createCompany() {
        const form = this.element.querySelector("form[name=company]");
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            await this.saveUser({company: form.querySelector("input[name=company]").value});
        });
        const editor = this.element.querySelector(".pixel-editor");
        this.element.querySelector(".save-logo").addEventListener("click", () => this.saveUser({logo: editor.pixels}));
        this.element.querySelector(".clear-logo").addEventListener("click", () => editor.setPixels?.(null));
        editor.addEventListener("change", () => this.drawLogoPreview(editor.pixels));
    }

    async saveUser(changes) {
        try {
            await api("PATCH", "/me", changes);
            const user = await api("GET", "/me");
            this.onUser(user);
            this.toast(t("fleet.saved"), "success");
        } catch (e) {
            this.toast(t(`errors.${e.code ?? "server_error"}`), "error");
        }
    }

    drawLogoPreview(logo) {
        const bus = this.designs.find((d) => d.type === "bus");
        if (bus == null) return;
        const image = this.element.querySelector(".logo-preview");
        image.src = this.preview.image({design: bus, cars: 1, colors: defaultColors(bus), show_logo: true}, logo);
        drawLogo(this.element.querySelector(".logo-small"), logo);
    }

    renderCompany() {
        const input = this.element.querySelector("input[name=company]");
        if (document.activeElement !== input) input.value = this.user?.company ?? this.user?.username ?? "";
        const editor = this.element.querySelector(".pixel-editor");
        if (editor.setPixels != null && !this.companyLoaded) {
            editor.setPixels(this.user?.logo ?? null);
            this.companyLoaded = true;
        }
        this.drawLogoPreview(editor.pixels ?? this.user?.logo ?? null);
    }
}
