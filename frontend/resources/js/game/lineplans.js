import {MAX_TIMETABLE_ROWS, TIMETABLE_INTERVAL} from "@shared/balancing.js";
import {buildingCenter} from "@shared/buildings.js";
import {nextDeparture, timetableOrDefault} from "@shared/timetable.js";
import {formatNumber, t} from "../i18n.js";
import {formatTime, lineName, lineSchedule, routeColorVar} from "./network.js";

const SVG = "http://www.w3.org/2000/svg";
const INTERVALS = [5, 10, 15, 20, 30, 60, 120].filter((i) => i >= TIMETABLE_INTERVAL[0] && i <= TIMETABLE_INTERVAL[1]);
const TABLE_DEPARTURES = 8;

function el(tag, classes = [], text = null) {
    const element = document.createElement(tag);
    element.classList.add(...classes);
    if (text != null) element.textContent = text;
    return element;
}

function svg(tag, attributes = {}, text = null) {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text != null) element.textContent = text;
    return element;
}

function button(label, classes, onClick) {
    const b = el("button", classes, label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
}

/**
 * The stops of a line on a band, with the minutes between them, like the plan inside a bus.
 */
export function routeStrip(city, line, names) {
    const schedule = lineSchedule(city, line);
    const count = line.stops.length;
    const width = 100 * count;
    const box = svg("svg", {viewBox: `0 0 ${width} 70`, class: "route-strip"});
    const color = `var(${routeColorVar(city, line)})`;
    box.appendChild(svg("line", {x1: 50, y1: 24, x2: width - 50, y2: 24, stroke: color, "stroke-width": 8}));
    // back to the first stop
    box.appendChild(
        svg("path", {
            d: `M ${width - 50} 24 v 14 H 50 v -14`,
            fill: "none",
            stroke: color,
            "stroke-width": 2,
            "stroke-dasharray": "4 4",
        }),
    );
    line.stops.forEach((id, index) => {
        const x = 50 + index * 100;
        box.appendChild(svg("rect", {x: x - 8, y: 16, width: 16, height: 16, class: "strip-stop", stroke: color}));
        box.appendChild(svg("text", {x, y: 58, class: "strip-name"}, names.get(id) ?? ""));
        if (schedule != null && index > 0) {
            const minutes = Math.round(schedule.minutes[index] - schedule.minutes[index - 1]);
            box.appendChild(svg("text", {x: x - 50, y: 12, class: "strip-minutes"}, `+${minutes} min`));
        }
    });
    return box;
}

/**
 * The timetable as 24 bars, one per hour, as high as the departures in that hour. A click selects the
 * part of the day, its interval is set with the buttons below.
 *
 * @param {Object} line
 * @param {(rows: Object[]) => void} onSave
 */
export function timetableEditor(line, onSave) {
    const rows = timetableOrDefault(line.timetable).map((row) => ({...row}));
    let selected = 0;
    let clickedHour = 0;
    const box = el("div", ["timetable-editor"]);
    const chart = el("div", ["timetable-chart"]);
    const controls = el("div", ["timetable-controls"]);

    const rowOf = (hour) => rows.reduce((found, row, index) => (row.from <= hour ? index : found), 0);
    const draw = () => {
        chart.replaceChildren();
        for (let hour = 0; hour < 24; hour++) {
            const index = rowOf(hour);
            const perHour = 60 / rows[index].interval;
            const column = el("div", ["hour"]);
            column.classList.toggle("selected", index === selected);
            column.classList.toggle("odd", index % 2 === 1);
            column.title = t("plan.hourTip", {hour, departures: formatNumber(perHour, 1)});
            const bar = el("div", ["bar"]);
            bar.style.height = `${Math.max(Math.min(perHour / 12, 1), 0.04) * 100}%`;
            column.append(bar, el("span", ["label"], hour % 3 === 0 ? String(hour) : ""));
            column.addEventListener("click", () => {
                selected = index;
                clickedHour = hour;
                draw();
            });
            chart.appendChild(column);
        }
        controls.replaceChildren();
        const row = rows[selected];
        const until = selected + 1 < rows.length ? rows[selected + 1].from : 24;
        controls.appendChild(el("b", [], t("plan.band", {from: row.from, until})));
        const chips = el("div", ["option-row"]);
        for (const interval of INTERVALS) {
            const chip = button(t("plan.every", {minutes: interval}), ["outlined", "small"], () => {
                row.interval = interval;
                draw();
            });
            chip.classList.toggle("active", row.interval === interval);
            chips.appendChild(chip);
        }
        controls.appendChild(chips);
        const actions = el("div", ["option-row"]);
        const split = button(t("plan.split", {hour: clickedHour}), ["outlined", "small"], () => {
            rows.push({from: clickedHour, interval: row.interval});
            rows.sort((a, b) => a.from - b.from);
            selected = rows.findIndex((r) => r.from === clickedHour);
            draw();
        });
        split.disabled = rows.length >= MAX_TIMETABLE_ROWS || rows.some((r) => r.from === clickedHour);
        const merge = button(t("plan.merge"), ["outlined", "small"], () => {
            rows.splice(selected, 1);
            selected = Math.max(selected - 1, 0);
            draw();
        });
        merge.disabled = selected === 0;
        actions.append(
            split,
            merge,
            button(t("fleet.save"), ["outlined", "small", "save"], () => onSave(rows)),
        );
        controls.appendChild(actions);
    };
    draw();
    box.append(chart, controls);
    return box;
}

/**
 * Timetable like the one on the wall at the stops: one row per stop, one column per departure.
 *
 * @param {Object} city
 * @param {Object} line
 * @param {Map<number, string>} names
 * @param {number} fromMinute - First departure at or after this minute.
 * @param {number} [count]
 */
export function classicTimetable(city, line, names, fromMinute, count = TABLE_DEPARTURES) {
    const schedule = lineSchedule(city, line);
    const box = el("div", ["classic-timetable"]);
    const head = el("div", ["classic-head"]);
    const badge = el("span", ["route-badge"], String(city.lines.indexOf(line) + 1));
    badge.style.background = `var(${routeColorVar(city, line)})`;
    head.append(badge, el("span", [], `${lineName(city, line)} → ${names.get(line.stops.at(-1)) ?? ""}`));
    box.appendChild(head);
    if (schedule == null) {
        box.appendChild(el("p", ["classic-empty"], t("plan.noVehicles")));
        return box;
    }
    const departures = [];
    let minute = nextDeparture(schedule.timetable, fromMinute);
    for (let i = 0; i < count; i++) {
        departures.push(minute);
        minute = nextDeparture(schedule.timetable, minute + 1);
    }
    const table = el("table");
    line.stops.forEach((id, index) => {
        const row = el("tr");
        row.appendChild(el("th", [], names.get(id) ?? ""));
        for (const departure of departures) {
            row.appendChild(el("td", [], formatTime(departure + schedule.minutes[index])));
        }
        table.appendChild(row);
    });
    box.appendChild(table);
    return box;
}

/**
 * All lines on one plan: the stations where they are in the city, the lines straight from stop to stop
 * next to each other where they share the way.
 */
export function networkPlan(city, names) {
    const stations = new Map();
    for (const line of city.lines) {
        for (const id of line.stops) {
            const object = city.objects.find((o) => o.id === id);
            if (object != null) stations.set(id, buildingCenter(object));
        }
    }
    const box = svg("svg", {class: "network-plan"});
    if (stations.size === 0) return box;
    const xs = [...stations.values()].map((p) => p.x);
    const ys = [...stations.values()].map((p) => p.y);
    const margin = 6;
    const minX = Math.min(...xs) - margin;
    const minY = Math.min(...ys) - margin;
    const width = Math.max(Math.max(...xs) - minX + margin, 20);
    const height = Math.max(Math.max(...ys) - minY + margin, 12);
    box.setAttribute("viewBox", `${minX} ${minY} ${width} ${height}`);
    city.lines.forEach((line, index) => {
        // lines on the same way lie next to each other
        const shift = (index - (city.lines.length - 1) / 2) * 0.35;
        const points = line.stops.filter((id) => stations.has(id)).map((id) => stations.get(id));
        if (points.length < 2) return;
        const path = [...points, points[0]].map((p) => `${p.x + shift},${p.y + shift}`).join(" ");
        box.appendChild(
            svg("polyline", {
                points: path,
                fill: "none",
                stroke: `var(${routeColorVar(city, line)})`,
                "stroke-width": 0.5,
                "stroke-linejoin": "round",
                class: line.type === "plane" ? "flight" : "",
            }),
        );
    });
    for (const [id, p] of stations) {
        box.appendChild(svg("circle", {cx: p.x, cy: p.y, r: 0.7, class: "plan-station"}));
        box.appendChild(svg("text", {x: p.x + 1, y: p.y - 1, class: "plan-name"}, names.get(id) ?? ""));
    }
    return box;
}
