import {MAX_TIMETABLE_ROWS, TIMETABLE_INTERVAL} from "@shared/balancing.js";
import {buildingCenter} from "@shared/buildings.js";
import {nextDeparture, timetableOrDefault} from "@shared/timetable.js";
import {formatNumber, t} from "../i18n.js";
import {formatTime, lineName, lineSchedule, routeColorVar} from "./network.js";
import {GAP, schematic} from "./schematic.js";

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

// width of a letter of the names compared with their height, to find a free place for them
const LETTER = 0.9;
const NAME_SIZE = 0.95;

/** Points along the drawn lines every half step, a name shouldn't lie on them. */
function linePoints(paths) {
    const result = [];
    for (const {points} of paths) {
        for (let i = 1; i < points.length; i++) {
            const p = points[i - 1];
            const q = points[i];
            const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 2);
            for (let k = 0; k <= steps; k++) {
                result.push({x: p.x + ((q.x - p.x) * k) / steps, y: p.y + ((q.y - p.y) * k) / steps});
            }
        }
    }
    return result;
}

/**
 * The name of a station where it is free: right, left, at an angle above or below. Other stations, the
 * names that are placed already and the lines count as taken, a name or station more than a piece of line.
 */
function placeName(station, name, stations, placed, onLines) {
    const width = name.length * NAME_SIZE * LETTER;
    const shift = (station.lines.length - 1) * (GAP / 2) + 0.9;
    const candidates = [
        {
            x: station.x + shift,
            y: station.y + 0.35,
            anchor: "start",
            box: [station.x + shift, station.y - 0.6, width, 1.2],
        },
        {
            x: station.x - shift,
            y: station.y + 0.35,
            anchor: "end",
            box: [station.x - shift - width, station.y - 0.6, width, 1.2],
        },
        {
            x: station.x + 0.5,
            y: station.y - shift,
            anchor: "start",
            angle: -45,
            box: [station.x, station.y - shift - width * 0.7, width * 0.75, width * 0.7],
        },
        {
            x: station.x + 0.3,
            y: station.y + shift + 0.8,
            anchor: "start",
            box: [station.x, station.y + shift, width, 1.2],
        },
    ];
    const inside = (x, y, w, h) => (p) => p.x > x && p.x < x + w && p.y > y && p.y < y + h;
    const overlap = ([x, y, w, h]) =>
        placed.filter(([px, py, pw, ph]) => x < px + pw && px < x + w && y < py + ph && py < y + h).length * 10 +
        [...stations.values()].filter((s) => s !== station && inside(x, y, w, h)(s)).length * 10 +
        onLines.filter(inside(x, y, w, h)).length;
    const best = candidates.reduce((a, b) => (overlap(b.box) < overlap(a.box) ? b : a));
    placed.push(best.box);
    return svg(
        "text",
        {
            x: best.x,
            y: best.y,
            class: "plan-name",
            "text-anchor": best.anchor,
            transform: best.angle == null ? "" : `rotate(${best.angle} ${best.x} ${best.y})`,
        },
        name,
    );
}

/**
 * The network plan like the printed ones at the stops: every way horizontal, vertical or at 45°, lines on
 * the same way next to each other, a white mark where lines meet, the names next to the stations and the
 * number of the line at its ends.
 */
export function networkPlan(city, names) {
    const points = new Map();
    for (const line of city.lines) {
        for (const id of line.stops) {
            const object = city.objects.find((o) => o.id === id);
            if (object != null) points.set(id, buildingCenter(object));
        }
    }
    const box = svg("svg", {class: "network-plan"});
    if (points.size === 0) return box;
    const {stations, paths} = schematic(points, city.lines);
    for (const {index, points: path} of paths) {
        if (path.length < 2) continue;
        const line = city.lines[index];
        box.appendChild(
            svg("polyline", {
                points: path.map((p) => `${p.x},${p.y}`).join(" "),
                stroke: `var(${routeColorVar(city, line)})`,
                class: `plan-line ${line.type === "plane" ? "flight" : ""}`,
            }),
        );
    }
    const placed = [];
    const onLines = linePoints(paths);
    for (const [id, station] of stations) {
        const direction = station.direction ?? {x: 1, y: 0};
        const across = Math.atan2(direction.y, direction.x) * (180 / Math.PI) + 90;
        if (station.lines.length > 1) {
            // a white mark across all lines where people can change
            const length = (station.lines.length - 1) * GAP + 0.9;
            box.appendChild(
                svg("rect", {
                    x: station.x - length / 2,
                    y: station.y - 0.45,
                    width: length,
                    height: 0.9,
                    rx: 0.45,
                    class: "plan-change",
                    transform: `rotate(${across} ${station.x} ${station.y})`,
                }),
            );
        } else {
            box.appendChild(svg("circle", {cx: station.x, cy: station.y, r: 0.38, class: "plan-stop"}));
        }
        box.appendChild(placeName(station, names.get(id) ?? "", stations, placed, onLines));
    }
    // the plan shows the stations with their names
    const xs = [...stations.values()].flatMap((p) => [p.x - 2, p.x + 2]);
    const ys = [...stations.values()].flatMap((p) => [p.y - 2, p.y + 3]);
    for (const [x, y, w, h] of placed) {
        xs.push(x, x + w);
        ys.push(y, y + h);
    }
    const margin = 1;
    const minX = Math.min(...xs) - margin;
    const minY = Math.min(...ys) - margin;
    const width = Math.max(Math.max(...xs) - minX + margin, 24);
    const height = Math.max(Math.max(...ys) - minY + margin, 14);
    box.setAttribute("viewBox", `${minX} ${minY} ${width} ${height}`);
    // the number of a line at both of its ends
    city.lines.forEach((line, index) => {
        const ends = [line.stops[0], line.stops.at(-1)].filter((id) => stations.has(id));
        for (const [n, id] of ends.entries()) {
            const station = stations.get(id);
            const x = station.x - 1.4 - n * 0.2;
            const y = station.y + 0.7 + station.lines.indexOf(index) * 1.25;
            box.append(
                svg("rect", {
                    x,
                    y,
                    width: 1.1,
                    height: 1.1,
                    fill: `var(${routeColorVar(city, line)})`,
                    class: "plan-badge",
                }),
                svg("text", {x: x + 0.55, y: y + 0.85, class: "plan-number"}, String(index + 1)),
            );
        }
    });
    return box;
}
