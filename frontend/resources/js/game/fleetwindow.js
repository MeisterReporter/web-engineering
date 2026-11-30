import {
    DRIVES,
    MANUFACTURERS,
    MAX_TIMETABLE_ROWS,
    START_YEAR,
    TIMETABLE_INTERVAL,
    VEHICLES,
} from "@shared/balancing.js";
import {effectFactor} from "@shared/effects.js";
import {gameYear} from "@shared/era.js";
import {freeDepotSlots} from "@shared/lines.js";
import {timetableOrDefault} from "@shared/timetable.js";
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
import {drawLogo} from "./vehiclemodel.js";
import {efficiencyItem, TenderEditor} from "./tendereditor.js";

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function button(label, classes, onClick) {
    const b = el("button", classes);
    if (classes.includes("rounded")) {
        b.appendChild(el("span", [], label));
    } else {
        b.textContent = label;
    }
    b.type = "button";
    b.addEventListener("click", onClick);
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
     * @param {(user: Object) => void} options.onUser - Called after company or logo changed.
     * @param {(message: string, type?: string) => void} options.toast
     */
    constructor(element, {preview, onAction, onNewLine, onUser, toast}) {
        this.element = element;
        this.preview = preview;
        this.onAction = onAction;
        this.onUser = onUser;
        this.toast = toast;

        element.querySelectorAll(".new-line button").forEach((b) => {
            b.addEventListener("click", () => onNewLine(b.attributes.getNamedItem("vehicle")?.value ?? "bus"));
        });
        element.addEventListener("panel-open", () => this.load());
        this.tabs = element.querySelectorAll(".tabs .tab");

        this.createTenderEditor();
        this.createCompany();
    }

    open(tab = 0) {
        SidePanel.open(this.element);
        this.tabs[tab].click();
    }

    year() {
        return gameYear(this.city.founded, Date.now());
    }

    /**
     * Price of a vehicle with the subsidies of the running events.
     */
    buyPrice(design, cars = undefined) {
        const factor = effectFactor(this.city.effects, "vehiclePrice", {type: design.type, drive: designDrive(design)});
        return Math.round(vehiclePrice(design, cars) * factor);
    }

    async load() {
        // the editor needs the models, they are loaded when the window opens the first time
        if (this.tenderEditor.wish == null) this.tenderEditor.reset("bus");
        try {
            [this.designs, this.tenders] = await Promise.all([
                api("GET", "/fleet/designs"),
                api("GET", "/fleet/tenders"),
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
        this.renderMarket();
        this.renderTenders();
        this.renderCompany();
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
            const icon = el("img");
            icon.src = `/img/icons/${line.type}.png`;
            icon.alt = "";
            const count = this.city.vehicles.filter((v) => v.line_id === line.id).length;
            item.append(icon, el("div", ["grow"], this.lineName(line)), el("b", [], t("fleet.vehicleCount", {count})));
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
        const vehicles = this.city.vehicles.filter((v) => v.line_id === line.id);
        const rates = this.city.rates.lines?.[line.id] ?? {riders: 0, income: 0, upkeep: 0, satisfaction: null};

        const header = el("div", ["flex", "items-center", "gap-4"]);
        header.append(
            el("h3", ["font-bold", "grow"], this.lineName(line)),
            button(t("lines.delete"), ["outlined"], () => this.onAction("DELETE", `/city/lines/${line.id}`)),
        );
        detail.appendChild(header);
        detail.appendChild(
            el(
                "p",
                ["text-mute"],
                t("fleet.lineStats", {
                    riders: formatNumber(rates.riders),
                    income: formatNumber(rates.income, 1),
                    upkeep: formatNumber(rates.upkeep, 1),
                }),
            ),
        );
        if (rates.satisfaction != null) {
            const satisfaction = el("p", ["flex", "items-center", "gap-2"]);
            const icon = el("img", ["small-icon"]);
            icon.src = "/img/icons/satisfaction.png";
            icon.alt = "";
            satisfaction.append(
                icon,
                el(
                    "span",
                    [],
                    t("fleet.lineSatisfaction", {
                        satisfaction: formatNumber(rates.satisfaction * 100),
                        tourists: formatNumber(rates.tourists),
                    }),
                ),
            );
            detail.appendChild(satisfaction);
        }

        // ticket price
        const range = VEHICLES[line.type].ticketPrice;
        const price = numberInput(line.price ?? range.default, range.min, range.max, 0.1);
        price.addEventListener("change", () =>
            this.onAction("PATCH", `/city/lines/${line.id}`, {price: Number(price.value)}),
        );
        const priceRow = el("label", ["form-row"], t("fleet.price"));
        priceRow.appendChild(price);
        detail.appendChild(priceRow);

        detail.appendChild(this.renderTimetable(line));
        detail.appendChild(this.renderVehicles(line, vehicles));
    }

    renderTimetable(line) {
        const box = el("div", ["timetable"]);
        box.appendChild(el("h4", ["font-bold"], t("fleet.timetable")));
        box.appendChild(el("p", ["text-mute", "hint"], t("fleet.timetableHint")));
        const rows = timetableOrDefault(line.timetable).map((row) => ({...row}));
        const table = el("div", ["timetable-rows"]);
        const draw = () => {
            table.replaceChildren();
            rows.forEach((row, index) => {
                const from = el("select", ["small"]);
                for (let hour = 0; hour < 24; hour++) {
                    const option = el("option", [], t("fleet.hour", {hour: String(hour).padStart(2, "0")}));
                    option.value = hour;
                    option.selected = hour === row.from;
                    from.appendChild(option);
                }
                from.disabled = index === 0;
                from.addEventListener("change", () => {
                    row.from = Number(from.value);
                });
                const interval = numberInput(row.interval, TIMETABLE_INTERVAL[0], TIMETABLE_INTERVAL[1]);
                interval.addEventListener("change", () => {
                    row.interval = Number(interval.value);
                });
                const entry = el("div", ["timetable-row"]);
                entry.append(el("span", [], t("fleet.from")), from, el("span", [], t("fleet.every")), interval);
                entry.append(el("span", [], t("fleet.minutes")));
                if (index > 0) {
                    entry.appendChild(
                        button(t("fleet.remove"), ["outlined", "small"], () => {
                            rows.splice(index, 1);
                            draw();
                        }),
                    );
                }
                table.appendChild(entry);
            });
        };
        draw();
        const actions = el("div", ["flex", "gap-2"]);
        actions.append(
            button(t("fleet.addRow"), ["outlined", "small"], () => {
                if (rows.length >= MAX_TIMETABLE_ROWS) return;
                rows.push({from: Math.min(rows.at(-1).from + 1, 23), interval: rows.at(-1).interval});
                draw();
            }),
            button(t("fleet.save"), ["rounded", "train"], () => {
                const sorted = [...rows].sort((a, b) => a.from - b.from);
                this.onAction("PATCH", `/city/lines/${line.id}`, {timetable: sorted});
            }),
        );
        box.append(table, actions);
        return box;
    }

    renderVehicles(line, vehicles) {
        const box = el("div", ["vehicles"]);
        box.appendChild(el("h4", ["font-bold"], t("fleet.vehicles")));
        for (const vehicle of vehicles) {
            const row = el("div", ["vehicle-row"]);
            const swatches = el("div", ["color-swatches"]);
            for (const color of vehicle.colors) {
                const swatch = el("span", ["swatch"]);
                swatch.style.background = color;
                swatches.appendChild(swatch);
            }
            const cars = line.type === "train" ? ` (${t("fleet.cars", {count: vehicle.cars})})` : "";
            row.append(swatches, el("div", ["grow"], `${vehicle.design.name}${cars}`));
            row.append(
                button(t("fleet.customize"), ["outlined", "small"], () => {
                    this.customizing = this.customizing === vehicle.id ? null : vehicle.id;
                    this.renderLineDetail();
                }),
                button(t("lines.sellVehicle"), ["outlined", "small"], () =>
                    this.onAction("DELETE", `/city/vehicles/${vehicle.id}`),
                ),
            );
            box.appendChild(row);
            if (this.customizing === vehicle.id) box.appendChild(this.renderCustomize(line, vehicle, vehicles));
        }
        const free = freeDepotSlots(this.city.objects, this.city.vehicles, line.type);
        const buy = button(t("fleet.buy"), ["rounded", "bus"], () => this.open(1));
        buy.disabled = free <= 0;
        box.appendChild(buy);
        if (free <= 0) box.appendChild(el("p", ["text-lose"], t("errors.no_depot_space")));
        return box;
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
        const maker = el("div", ["text-mute"], MANUFACTURERS[design.manufacturer].name);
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
        const hint = el(
            "p",
            ["text-mute", "hint"],
            line == null ? t("fleet.marketHint") : t("fleet.marketFor", {line: this.lineName(line)}),
        );
        market.appendChild(hint);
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
            if (cost < vehiclePrice(design)) tag += ` (${t("fleet.subsidized")})`;
            actions.push(el("div", [cost < vehiclePrice(design) ? "text-win" : "text-bus"], tag));
            if (design.id.startsWith("custom:")) actions.push(el("div", ["text-win"], t("fleet.ownDesign")));
            else if ((design.year ?? 0) > year - NEW_YEARS) actions.push(el("div", ["text-win"], t("fleet.isNew")));
            if (line != null) {
                const buy = button(t("fleet.buyFor"), ["rounded", "bus"], async () => {
                    await this.onAction("POST", `/city/lines/${line.id}/vehicles`, {design: design.id});
                    this.open(0);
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
                    maker: MANUFACTURERS[design.manufacturer].name,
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
