// The title screen: a small story in pixel art that runs with the title song. Scenes of the game one after
// another, each four bars long: the morning over the city, a bus, a train, planes, shopping, the engineers in
// the lab, a strike, the company and the politicians, and the city at night with fireworks.
// Everything is drawn with rectangles on a 320 x 180 canvas, the browser scales it up without smoothing.

const W = 320;
const H = 180;
// the title song: 129 beats per minute, a scene is four bars
const BAR = (60 / 129) * 4;
const SCENE = BAR * 4;
const SONG = 75.04;
// the music fades in at the start and out at the end, seconds
const FADE_IN = 0.4;
const FADE_OUT = 5;
// the name of the game that the last fireworks write into the sky, 4 pixels per pixel of the font
const TITLE = "ÖPNV EMPIRE";
const TITLE_SCALE = 4;
const TITLE_TOP = 30;
// when in the finale the rockets for the name go up, five of them side by side
const TITLE_ROCKETS = 5.6;
const ROCKETS = [70, 115, 160, 205, 250];
// the blinds between two scenes, seconds
const WIPE = 0.18;

const C = {
    black: "#05060c",
    night: "#0b0d17",
    navy: "#141a2b",
    line: "#2c3a63",
    lineHi: "#4a5d96",
    steel: "#8c97c2",
    ink: "#e8ecff",
    white: "#f1f1f1",
    bus: "#ffbf3c",
    busDark: "#c98a1c",
    cream: "#ffe08a",
    train: "#4aa8ff",
    trainDark: "#2f6fb5",
    sky: "#6fb8e8",
    skyLight: "#9fd2ff",
    win: "#5be8c4",
    winDark: "#2fa88a",
    red: "#e8534a",
    redDark: "#a8302a",
    grass: "#4f8a3c",
    grassDark: "#2f5e2a",
    grassLight: "#7fbf5c",
    sand: "#c9b27a",
    wood: "#8a5a32",
    asphalt: "#3a3d4a",
    concrete: "#9a9a92",
    brick: "#a8513a",
    roof: "#8a3b32",
    wall: "#d8d2c0",
    skin: "#f0c29a",
    skinDark: "#8d5534",
    hair: "#2a1a14",
    water: "#1e4f8a",
    waterLight: "#3d7fb8",
};
const SHIRTS = [C.red, C.win, C.train, C.bus, C.brick, C.steel];

// a 3 x 5 pixel font for the signs, every row three bits
const FONT = {
    A: [2, 5, 7, 5, 5],
    B: [6, 5, 6, 5, 6],
    C: [3, 4, 4, 4, 3],
    D: [6, 5, 5, 5, 6],
    E: [7, 4, 6, 4, 7],
    F: [7, 4, 6, 4, 4],
    G: [3, 4, 5, 5, 3],
    H: [5, 5, 7, 5, 5],
    I: [7, 2, 2, 2, 7],
    J: [1, 1, 1, 5, 2],
    K: [5, 5, 6, 5, 5],
    L: [4, 4, 4, 4, 7],
    M: [5, 7, 7, 5, 5],
    N: [6, 5, 5, 5, 5],
    O: [2, 5, 5, 5, 2],
    P: [6, 5, 6, 4, 4],
    R: [6, 5, 6, 5, 5],
    S: [3, 4, 2, 1, 6],
    T: [7, 2, 2, 2, 2],
    U: [5, 5, 5, 5, 7],
    V: [5, 5, 5, 5, 2],
    W: [5, 5, 7, 7, 5],
    X: [5, 5, 2, 5, 5],
    Z: [7, 1, 2, 4, 7],
    0: [2, 5, 5, 5, 2],
    1: [2, 6, 2, 2, 7],
    2: [6, 1, 2, 4, 7],
    3: [6, 1, 2, 1, 6],
    4: [5, 5, 7, 1, 1],
    5: [7, 4, 6, 1, 6],
    6: [3, 4, 6, 5, 2],
    7: [7, 1, 2, 2, 2],
    8: [2, 5, 2, 5, 2],
    9: [2, 5, 3, 1, 6],
    Ö: [5, 0, 7, 5, 7],
    "!": [2, 2, 2, 0, 2],
    "%": [5, 1, 2, 4, 5],
    "+": [0, 2, 7, 2, 0],
    "€": [3, 6, 4, 6, 3],
    " ": [0, 0, 0, 0, 0],
};

/** Always the same numbers for the same seed, so the skylines don't flicker. */
function random(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

const ease = (t) => t * t * (3 - 2 * t);
const clamp = (t) => Math.min(Math.max(t, 0), 1);
// position between a and b at the time `t` of a move from `from` to `to`
const move = (t, from, to, a, b) => a + (b - a) * ease(clamp((t - from) / (to - from)));

class Painter {
    ox = 0;
    oy = 0;
    s = 1;

    constructor(ctx) {
        this.ctx = ctx;
    }

    rect(x, y, w, h, color) {
        this.ctx.fillStyle = color;
        const s = this.s;
        this.ctx.fillRect(
            Math.round(this.ox + Math.round(x) * s),
            Math.round(this.oy + Math.round(y) * s),
            Math.round(w) * s,
            Math.round(h) * s,
        );
    }

    /** Draws `draw` with its 0, 0 at x, y and `size` times as big, the actors are drawn like this. */
    at(x, y, size, draw) {
        const saved = [this.ox, this.oy, this.s];
        this.ox = Math.round(x);
        this.oy = Math.round(y);
        this.s = size;
        draw();
        [this.ox, this.oy, this.s] = saved;
    }

    px(x, y, color) {
        this.rect(x, y, 1, 1, color);
    }

    text(string, x, y, color, scale = 1) {
        let cx = Math.round(x);
        for (const char of string) {
            const glyph = FONT[char] ?? FONT[" "];
            glyph.forEach((row, ry) => {
                for (let rx = 0; rx < 3; rx++) {
                    if (row & (4 >> rx)) this.rect(cx + rx * scale, y + ry * scale, scale, scale, color);
                }
            });
            cx += 4 * scale;
        }
    }

    textWidth(string, scale = 1) {
        return string.length * 4 * scale - scale;
    }

    /** The sky in bands from top to bottom, like a palette with few colors. */
    sky(colors) {
        const band = Math.ceil(H / colors.length);
        colors.forEach((color, i) => this.rect(0, i * band, W, band + 1, color));
    }

    stars(seed, alpha = 1) {
        const r = random(seed);
        for (let i = 0; i < 60; i++) {
            const x = r() * W;
            const y = r() * H * 0.6;
            if (r() < alpha) this.px(x, y, r() < 0.2 ? C.bus : C.ink);
        }
    }

    cloud(x, y, size = 1) {
        const w = 18 * size;
        this.rect(x + 4 * size, y, w - 8 * size, 3 * size, C.white);
        this.rect(x, y + 3 * size, w, 4 * size, C.white);
        this.rect(x + 2 * size, y + 7 * size, w - 4 * size, 1 * size, C.skyLight);
    }

    /** A row of houses: seed, ground, color, how high, windows lit or not, moved by `scroll`. */
    skyline(seed, base, color, height, {lit = 0, windowColor = C.cream, scroll = 0, gap = 2} = {}) {
        const r = random(seed);
        const span = W + 80;
        let x = -((scroll % span) + span) % span;
        const houses = [];
        let cx = 0;
        while (cx < span) {
            const w = 10 + Math.floor(r() * 16);
            const h = height * (0.4 + r() * 0.6);
            houses.push({x: cx, w, h, seed: Math.floor(r() * 1000)});
            cx += w + gap;
        }
        for (const offset of [x, x + span]) {
            for (const house of houses) {
                const hx = offset + house.x;
                if (hx > W || hx + house.w < 0) continue;
                this.rect(hx, base - house.h, house.w, house.h, color);
                const wr = random(house.seed);
                for (let wy = base - house.h + 3; wy < base - 3; wy += 4) {
                    for (let wx = hx + 2; wx < hx + house.w - 2; wx += 3) {
                        if (wr() < lit) this.px(wx, wy, windowColor);
                    }
                }
            }
        }
    }

    ground(y, color, line = null) {
        this.rect(0, y, W, H - y, color);
        if (line) this.rect(0, y, W, 1, line);
    }

    road(y, scroll = 0) {
        this.rect(0, y, W, 14, C.asphalt);
        this.rect(0, y - 2, W, 2, C.concrete);
        for (let x = -((scroll % 16) + 16) % 16; x < W; x += 16) this.rect(x, y + 6, 8, 1, C.bus);
    }

    tree(x, base, size = 1) {
        this.rect(x + 3 * size, base - 5 * size, 2 * size, 5 * size, C.wood);
        this.rect(x, base - 12 * size, 8 * size, 7 * size, C.grassDark);
        this.rect(x + 1 * size, base - 13 * size, 6 * size, 2 * size, C.grass);
    }

    /** Bus seen from the side, facing right: the company bus in its yellow. */
    bus(x, base, {door = 0, color = C.bus, dark = C.busDark, lights = false} = {}) {
        const y = base - 14;
        this.rect(x + 1, y, 33, 11, color);
        this.rect(x, y + 2, 35, 8, color);
        this.rect(x, y + 9, 35, 2, dark);
        for (let wx = x + 3; wx < x + 28; wx += 6) this.rect(wx, y + 2, 5, 4, C.skyLight);
        // windscreen and the door at the front
        this.rect(x + 30, y + 2, 4, 5, C.skyLight);
        this.rect(x + 24, y + 2, 4, 7, door > 0.5 ? C.black : C.trainDark);
        this.px(x + 34, y + 8, lights ? C.white : C.cream);
        this.px(x, y + 8, C.red);
        for (const wx of [x + 6, x + 27]) {
            this.rect(wx - 2, base - 4, 5, 4, C.black);
            this.rect(wx - 1, base - 3, 3, 2, C.steel);
        }
    }

    /** Train with a locomotive (right) and its cars. */
    train(x, base, cars = 2, color = C.train) {
        for (let i = 0; i < cars; i++) {
            const cx = x + i * 31;
            this.rect(cx, base - 13, 29, 10, color);
            this.rect(cx, base - 4, 29, 1, C.trainDark);
            for (let wx = cx + 2; wx < cx + 27; wx += 5) this.rect(wx, base - 11, 3, 3, C.ink);
            for (const wx of [cx + 4, cx + 23]) this.rect(wx - 2, base - 3, 5, 3, C.black);
        }
        const lx = x + cars * 31;
        this.rect(lx, base - 13, 22, 10, C.red);
        this.rect(lx + 16, base - 13, 6, 5, C.ink);
        this.rect(lx + 2, base - 16, 10, 3, C.redDark);
        this.rect(lx, base - 4, 22, 1, C.redDark);
        for (const wx of [lx + 4, lx + 17]) this.rect(wx - 2, base - 3, 5, 3, C.black);
        // the pantograph to the wire
        this.rect(lx + 6, base - 19, 1, 3, C.steel);
        this.rect(lx + 4, base - 19, 5, 1, C.steel);
    }

    /** Plane facing right, `climb` lifts the nose by pixels. */
    plane(x, y, climb = 0) {
        const tilt = (px) => Math.round((px / 34) * climb);
        for (let i = 0; i < 34; i++) {
            const top = y - tilt(i);
            this.rect(x + i, top + (i > 30 ? 1 : 0), 1, i > 30 ? 3 : 5, C.ink);
            this.px(x + i, top + 4, C.steel);
            if (i % 3 === 0 && i > 6 && i < 28) this.px(x + i, top + 1, C.train);
        }
        // tail and wings
        this.rect(x, y - 5, 4, 5, C.red);
        this.rect(x + 12, y + 3 - tilt(12), 10, 2, C.steel);
        this.rect(x + 14, y + 5 - tilt(14), 6, 1, C.lineHi);
    }

    /**
     * A person 4 pixels wide: look picks shirt, skin and hair, the frame moves the legs.
     */
    person(x, base, look = 0, frame = 0, {bag = false, sign = null, coat = false, suit = false} = {}) {
        const shirt = suit ? C.black : coat ? C.white : SHIRTS[look % SHIRTS.length];
        const skin = look % 3 === 2 ? C.skinDark : C.skin;
        const y = base - 10;
        this.rect(x, y, 4, 1, look % 2 ? C.hair : C.wood);
        this.rect(x, y + 1, 4, 2, skin);
        this.rect(x, y + 3, 4, 4, shirt);
        if (suit) this.px(x + 2, y + 3, C.red);
        const legs = frame % 2 === 0 ? [0, 3] : [1, 2];
        for (const lx of legs) this.rect(x + lx, y + 7, 1, 3, suit ? C.black : C.line);
        if (bag) this.rect(x + 4, y + 5, 3, 3, C.bus);
        if (sign != null) {
            const width = this.textWidth(sign) + 4;
            this.rect(x + 1, y - 9, 1, 9, C.wood);
            this.rect(x + 2 - width / 2, y - 16, width, 8, C.white);
            this.text(sign, x + 4 - width / 2, y - 14, C.red);
        }
    }

    /** Stripes like an old film between two scenes: they close at the end and open at the start. */
    blinds(amount) {
        if (amount <= 0) return;
        const step = 16;
        for (let x = 0; x < W; x += step) this.rect(x, 0, Math.ceil(step * amount), H, C.black);
    }
}

// ---------------------------------------------------------------- the scenes, t in seconds from their start

function intro(p, t) {
    // night turns into a morning over the skyline, the sun comes up
    const dawn = clamp(t / 5);
    p.sky(dawn < 0.5 ? [C.black, C.night, C.navy, C.line, C.line] : [C.navy, C.line, C.lineHi, C.red, C.bus]);
    p.stars(3, 1 - dawn);
    const sun = move(t, 0.5, 6.5, 150, 62);
    p.rect(232, sun, 24, 24, C.bus);
    p.rect(235, sun - 3, 18, 30, C.bus);
    p.rect(229, sun + 3, 30, 18, C.bus);
    p.rect(238, sun + 4, 6, 4, C.cream);
    p.skyline(11, 140, C.navy, 70, {lit: 0.5 * (1 - dawn) + 0.1, gap: 0});
    p.skyline(29, 160, C.black, 50, {lit: 0.4 * (1 - dawn), scroll: 30, gap: 0});
    p.ground(160, C.black);
}

function busScene(p, t) {
    // the bus comes, stops, three people get on, it drives on
    p.sky([C.sky, C.sky, C.skyLight, C.skyLight]);
    const scroll = t * 6;
    p.cloud(40 - scroll * 0.3, 20, 1);
    p.cloud(200 - scroll * 0.3, 34, 1);
    p.skyline(5, 122, C.steel, 60, {lit: 0, scroll: scroll * 0.4});
    p.skyline(17, 138, C.lineHi, 46, {lit: 0.3, windowColor: C.skyLight, scroll: scroll});
    p.ground(138, C.grass, C.grassLight);
    p.road(150, scroll * 2);
    p.rect(0, 164, W, 16, C.grassDark);
    // the stop
    const stop = 210;
    p.rect(stop, 104, 3, 44, C.steel);
    p.rect(stop - 6, 96, 15, 11, C.bus);
    p.text("H", stop, 99, C.black);
    // the door is at 24..28 of the bus, twice as big it stops with the door at the stop
    const halt = stop - 58;
    const bus = t < 2.6 ? move(t, 0, 2.6, -80, halt) : t < 4.4 ? halt : move(t, 4.4, 7.4, halt, W + 20);
    const door = t > 2.7 && t < 4.3 ? 1 : 0;
    for (let i = 0; i < 3; i++) {
        // they walk to the door one after another and are gone inside
        const enter = 2.9 + i * 0.4;
        if (t > enter + 0.35) continue;
        const px = t < enter ? stop + 8 + i * 12 : move(t, enter, enter + 0.35, stop + 8 + i * 12, stop - 6);
        p.at(px, 148, 2, () => p.person(0, 0, i + 1, Math.floor(t * 6)));
    }
    p.at(bus, 162, 2, () => p.bus(0, 0, {door}));
}

function trainScene(p, t) {
    // over the river on a bridge, the hills behind
    p.sky([C.sky, C.skyLight, C.skyLight, C.white]);
    p.cloud(250 - t * 4, 18, 2);
    p.cloud(60 - t * 3, 40, 1);
    const r = random(8);
    for (let i = 0; i < 6; i++) {
        const hx = i * 64 - 20 - t * 2;
        const hh = 30 + r() * 26;
        p.rect(hx, 130 - hh, 70, hh + 10, i % 2 ? C.grass : C.grassDark);
        p.rect(hx + 10, 126 - hh, 50, 6, i % 2 ? C.grass : C.grassDark);
    }
    p.ground(130, C.grassDark);
    p.rect(0, 140, W, 40, C.water);
    for (let i = 0; i < 12; i++) p.rect(((i * 37 + t * 20) % (W + 20)) - 10, 146 + (i % 4) * 8, 6, 1, C.waterLight);
    // the bridge: a deck on pillars and a steel truss
    p.rect(0, 124, W, 4, C.concrete);
    for (let x = 20; x < W; x += 70) p.rect(x, 128, 6, 52, C.concrete);
    for (let x = 0; x < W; x += 12) {
        p.rect(x, 108, 1, 16, C.steel);
        for (let k = 0; k < 12; k++) p.px(x + k, 108 + Math.floor(k * 1.33), C.steel);
    }
    p.rect(0, 107, W, 1, C.steel);
    p.at(move(t, 0, 7.4, -300, W + 10), 124, 2, () => p.train(0, 0, 2));
    // birds
    for (let i = 0; i < 3; i++) {
        const bx = 40 + i * 14 + t * 12;
        const by = 50 + i * 4 + Math.sin(t * 3 + i) * 2;
        const up = Math.floor(t * 5 + i) % 2;
        p.px(bx, by - up, C.black);
        p.px(bx + 1, by, C.black);
        p.px(bx + 2, by - up, C.black);
    }
}

function planeScene(p, t) {
    // a plane takes off, another one flies over the clouds
    p.sky([C.trainDark, C.train, C.sky, C.skyLight]);
    p.cloud(280 - t * 10, 30, 2);
    p.cloud(120 - t * 8, 60, 1);
    p.cloud(20 - t * 6, 16, 1);
    p.at(move(t, 0, 7.4, -80, W + 20), 34, 2, () => p.plane(0, 0, 0));
    p.ground(140, C.grassDark);
    p.rect(0, 140, W, 12, C.asphalt);
    for (let x = 0; x < W; x += 20) p.rect(x, 145, 10, 1, C.white);
    // tower and hall
    p.rect(250, 96, 8, 44, C.wall);
    p.rect(246, 88, 16, 10, C.skyLight);
    p.rect(246, 86, 16, 2, C.line);
    p.rect(270, 116, 46, 24, C.steel);
    p.rect(270, 112, 46, 4, C.lineHi);
    const roll = move(t, 0.5, 4, -10, 150);
    const lift = t < 3.2 ? 0 : (t - 3.2) ** 2 * 9;
    const climb = t < 3.2 ? 0 : Math.min((t - 3.2) * 6, 10);
    p.at(t < 4 ? roll : 150 + (t - 4) * 50, 134 - lift, 2, () => p.plane(0, 0, climb));
}

function shoppingScene(p, t) {
    // people go shopping, come out with bags, the till rings
    p.sky([C.sky, C.skyLight, C.skyLight, C.skyLight]);
    p.skyline(41, 110, C.steel, 50, {scroll: 10});
    p.ground(150, C.concrete, C.white);
    // the market with a striped awning and its sign
    p.rect(40, 70, 130, 80, C.wall);
    p.rect(40, 66, 130, 4, C.roof);
    p.rect(70, 74, 70, 11, C.red);
    p.text("MARKT", 95, 77, C.white);
    for (let x = 40; x < 170; x += 10) p.rect(x, 90, 5, 6, C.red);
    for (let x = 45; x < 170; x += 10) p.rect(x, 90, 5, 6, C.white);
    p.rect(52, 102, 26, 20, C.skyLight);
    p.rect(132, 102, 26, 20, C.skyLight);
    p.rect(92, 108, 26, 42, C.black);
    p.rect(94, 110, 22, 40, C.trainDark);
    // a bakery next to it
    p.rect(190, 92, 70, 58, C.brick);
    p.rect(198, 98, 54, 9, C.cream);
    p.text("BROT", 217, 100, C.brick);
    p.rect(204, 114, 18, 16, C.skyLight);
    p.rect(232, 118, 14, 32, C.wood);
    for (let i = 0; i < 6; i++) {
        // in at the door, out again with a bag
        const cycle = (t + i * 1.2) % 7;
        const inside = cycle > 3 && cycle < 4;
        if (inside) continue;
        const out = cycle >= 4;
        const x = out ? move(cycle, 4, 7, 100, i % 2 ? -20 : W + 10) : move(cycle, 0, 3, i % 2 ? -20 : W + 10, 100);
        p.at(x, 150, 2, () => p.person(0, 0, i, Math.floor(t * 6), {bag: out}));
    }
    // coins over the till
    for (const at of [2.2, 3.6, 5.0]) {
        const age = t - at;
        if (age < 0 || age > 0.8) continue;
        const cy = 56 - age * 30;
        p.at(98, cy, 2, () => {
            p.rect(1, 0, 5, 7, C.bus);
            p.rect(0, 1, 7, 5, C.bus);
            p.rect(2, 2, 3, 3, C.cream);
        });
    }
}

function labScene(p, t) {
    // the engineers put a new bus together on the blueprint, when the drums are back it drives out
    p.sky([C.navy, C.navy, C.navy]);
    p.rect(0, 0, W, 130, C.trainDark);
    for (let x = 0; x < W; x += 10) p.rect(x, 0, 1, 130, C.train);
    for (let y = 0; y < 130; y += 10) p.rect(0, y, W, 1, C.train);
    p.ground(130, C.line, C.lineHi);
    // the parts come together in the middle
    const cx = 125;
    const cy = 48;
    const parts = [
        {from: [-60, -20], at: 0.6, draw: () => p.rect(0, 0, 35, 9, C.bus)},
        {from: [300, -10], at: 1.2, draw: () => p.rect(3, 2, 26, 4, C.skyLight)},
        {from: [-40, 140], at: 1.8, draw: () => p.rect(4, 10, 5, 4, C.black)},
        {from: [300, 140], at: 2.4, draw: () => p.rect(25, 10, 5, 4, C.black)},
    ];
    const built = t > 3.8;
    if (!built) {
        // the plan of the bus in white lines, the parts fly onto it
        p.at(cx - 35, cy, 2, () => {
            p.rect(0, 0, 35, 1, C.ink);
            p.rect(0, 14, 35, 1, C.ink);
            p.rect(0, 0, 1, 15, C.ink);
            p.rect(35, 0, 1, 15, C.ink);
        });
        for (const part of parts) {
            if (t <= part.at - 0.6) continue;
            const x = move(t, part.at - 0.6, part.at, part.from[0], cx - 35);
            const y = move(t, part.at - 0.6, part.at, part.from[1], cy);
            p.at(x, y, 2, part.draw);
        }
    } else {
        p.at(move(t, 3.8, 7.2, cx - 35, W + 20), 130, 2, () => p.bus(0, 0, {lights: true}));
        for (let k = 0; k < 10; k++) {
            const age = t - 3.8 - k * 0.05;
            if (age > 0 && age < 0.7) {
                p.rect(cx + Math.cos(k * 1.7) * age * 90, cy + 15 + Math.sin(k * 2.3) * age * 60, 2, 2, C.cream);
            }
        }
    }
    // two engineers at their desks, the arms move while they work
    for (const [x, look] of [
        [30, 1],
        [262, 2],
    ]) {
        p.at(x, 130, 2, () => {
            p.rect(-6, -14, 20, 3, C.wood);
            p.rect(-4, -11, 2, 11, C.wood);
            p.rect(10, -11, 2, 11, C.wood);
            p.rect(-4, -16, 7, 2, C.ink);
            p.person(0, 0, look, 0, {coat: true});
            const arm = Math.floor(t * 4) % 2;
            p.px(4, -7 - arm, C.white);
            p.px(5, -8 - arm, C.skin);
        });
    }
}

function strikeScene(p, t) {
    // the staff marches in front of the depot with signs, the newspaper flies in
    p.sky([C.line, C.lineHi, C.steel, C.steel]);
    p.rect(30, 60, 260, 80, C.concrete);
    p.rect(30, 54, 260, 6, C.redDark);
    for (let i = 0; i < 4; i++) {
        p.rect(44 + i * 62, 80, 46, 60, C.navy);
        for (let y = 82; y < 140; y += 4) p.rect(44 + i * 62, y, 46, 1, C.line);
    }
    p.rect(120, 63, 80, 9, C.bus);
    p.text("DEPOT", 150, 65, C.black);
    p.ground(140, C.asphalt, C.concrete);
    const signs = ["STREIK!", "MEHR LOHN", "STREIK!", "+10%"];
    for (let i = 0; i < 4; i++) {
        const x = ((i * 95 + t * 22) % (W + 80)) - 40;
        const hop = Math.floor(t * 4 + i) % 2;
        p.at(x, 172 - hop * 2, 2, () => p.person(0, 0, i, Math.floor(t * 5), {sign: signs[i]}));
    }
    // the newspaper turns into the picture and lands
    if (t > 3.6) {
        const k = clamp((t - 3.6) / 0.6);
        const w = Math.round(30 + 90 * k);
        const h = Math.round(20 + 60 * k);
        const x = 160 - w / 2;
        const y = 70 - h / 2 + (1 - k) * -40;
        p.rect(x, y, w, h, C.wall);
        if (k >= 1) {
            p.rect(x + 4, y + 4, w - 8, 1, C.black);
            p.text("STREIK!", 160 - p.textWidth("STREIK!", 2) / 2, y + 10, C.redDark, 2);
            for (let row = 0; row < 6; row++) p.rect(x + 8, y + 26 + row * 6, w - 16 - (row % 2) * 20, 2, C.steel);
        }
    }
}

/** The boss of the company as a puppeteer: top hat, suit, a grin, the right hand up with the cross. */
function puppeteer(p) {
    p.rect(2, -4, 2, 4, C.black);
    p.rect(6, -4, 2, 4, C.black);
    p.rect(1, -1, 3, 1, C.line);
    p.rect(6, -1, 3, 1, C.line);
    p.rect(1, -11, 8, 7, C.black);
    p.rect(4, -11, 2, 2, C.white);
    p.rect(5, -10, 1, 4, C.red);
    p.rect(0, -11, 1, 5, C.black);
    p.px(0, -6, C.skin);
    p.rect(9, -15, 1, 5, C.black);
    p.px(9, -16, C.skin);
    p.rect(2, -16, 6, 5, C.skin);
    p.px(3, -14, C.black);
    p.px(6, -14, C.black);
    p.rect(3, -12, 4, 1, C.redDark);
    p.px(7, -13, C.redDark);
    p.rect(1, -17, 8, 1, C.black);
    p.rect(2, -22, 6, 5, C.black);
    p.rect(2, -18, 6, 1, C.bus);
}

function politicsScene(p, t) {
    // the boss stands on the town hall and holds the strings, the politicians dance, the law is stamped
    p.sky([C.navy, C.line, C.line, C.lineHi]);
    p.stars(5, 0.4);
    p.rect(60, 126, 200, 42, C.wall);
    p.rect(52, 120, 216, 6, C.concrete);
    // the gable: wide at the bottom, a point at the top
    for (let k = 0; k < 14; k++) {
        const half = 108 - k * 7.6;
        p.rect(160 - half, 119 - k, half * 2, 1, k % 5 === 0 ? C.concrete : C.wall);
    }
    for (let x = 72; x < 252; x += 22) p.rect(x, 128, 5, 40, C.concrete);
    p.rect(152, 146, 16, 22, C.wood);
    p.ground(168, C.concrete, C.white);
    // the puppeteer, three times as big, his hand with the cross at the top
    const bx = 145;
    const by = 106;
    p.at(bx, by, 3, () => puppeteer(p));
    const hand = {x: bx + 9 * 3 + 1, y: by - 16 * 3};
    const tilt = Math.sin(t * 3) * 6;
    const ends = [
        {x: hand.x - 26, y: hand.y + tilt},
        {x: hand.x, y: hand.y},
        {x: hand.x + 26, y: hand.y - tilt},
    ];
    for (let k = 0; k <= 26; k++) {
        p.rect(hand.x - 26 + k * 2, hand.y + tilt - (tilt * k) / 13, 2, 2, C.wood);
    }
    p.rect(hand.x - 1, hand.y - 6, 2, 12, C.wood);
    // three politicians on the square, each pulled up by its string
    for (let i = 0; i < 3; i++) {
        const x = 96 + i * 60;
        const pull = ends[i].y - hand.y;
        const y = 182 - 4 + pull * 0.5 + Math.sin(t * 6 + i * 2) * 2;
        const head = {x: x + 4, y: y - 20};
        for (let k = 0; k <= 1; k += 0.02) {
            p.px(ends[i].x + (head.x - ends[i].x) * k, ends[i].y + (head.y - ends[i].y) * k, C.ink);
        }
        p.at(x, y, 2, () => {
            p.person(0, 0, i + 2, Math.floor(t * 6 + i));
            p.rect(-1, -12, 6, 1, i === 1 ? C.red : C.train);
        });
    }
    // money falls from his other hand
    if (t > 1.2 && t < 2.4) {
        const my = move(t, 1.2, 2.4, by - 18, 150);
        p.at(bx - 4, my, 2, () => {
            p.rect(0, 0, 6, 6, C.bus);
            p.text("€", 1, 1, C.black);
        });
    }
    // the stamp
    if (t > 5.0) {
        const k = clamp((t - 5.0) / 0.15);
        const scale = 2;
        const word = "BESCHLOSSEN";
        const width = p.textWidth(word, scale) + 10;
        const x = 160 - width / 2;
        const y = 128 - (1 - k) * 30;
        p.rect(x, y, width, 18, C.red);
        p.rect(x + 2, y + 2, width - 4, 14, C.wall);
        p.text(word, x + 5, y + 4, C.red, scale);
    }
}

// where the pixels of the name are, the top left of each block
let titlePixels = null;
function namePixels(p) {
    if (titlePixels != null) return titlePixels;
    const left = Math.round((W - p.textWidth(TITLE, TITLE_SCALE)) / 2);
    const r = random(77);
    titlePixels = [];
    [...TITLE].forEach((char, c) => {
        (FONT[char] ?? FONT[" "]).forEach((row, ry) => {
            for (let rx = 0; rx < 3; rx++) {
                if (!(row & (4 >> rx))) continue;
                const x = left + (c * 4 + rx) * TITLE_SCALE;
                const rocket = Math.min(Math.max(Math.round((x - ROCKETS[0]) / 45), 0), ROCKETS.length - 1);
                titlePixels.push({
                    x,
                    y: TITLE_TOP + ry * TITLE_SCALE,
                    rocket,
                    angle: r() * Math.PI * 2,
                    reach: 14 + r() * 14,
                });
            }
        });
    });
    return titlePixels;
}

function finale(p, t, length) {
    // the city at night: windows light up, everything drives and flies, fireworks over it
    p.sky([C.black, C.night, C.navy, C.navy, C.line]);
    p.stars(17, 1);
    const lit = clamp(t / 3);
    p.skyline(23, 132, C.navy, 80, {lit: 0.6 * lit});
    p.skyline(31, 150, C.black, 60, {lit: 0.5 * lit, scroll: 20});
    p.ground(150, C.black);
    p.road(152, t * 30);
    p.bus(((t * 40) % (W + 60)) - 40, 164, {lights: true});
    p.train(W - ((t * 50) % (W + 200)), 146, 2);
    p.plane(((t * 30) % (W + 60)) - 40, 74 + Math.sin(t) * 3, 2);
    // fireworks: a rocket goes up and bursts into a ring of pixels, before and around the name
    const colors = [C.bus, C.win, C.red, C.train, C.ink];
    const bursts = [0.8, 1.9, 3.0, 4.1, 9.6, 11.2, 12.6];
    bursts.forEach((start, i) => {
        const age = t - start;
        if (age < 0 || age > 2) return;
        const late = start > TITLE_ROCKETS;
        const x = late ? (i % 2 ? 36 : 284) : 40 + ((i * 97) % 240);
        const top = late ? 70 + (i % 3) * 8 : 30 + ((i * 31) % 40);
        if (age < 0.6) {
            p.px(x, 150 - (150 - top) * (age / 0.6), C.cream);
            return;
        }
        const spread = (age - 0.6) * (late ? 24 : 34);
        const size = age > 1.6 ? 1 : 2;
        for (let k = 0; k < 18; k++) {
            const a = (k / 18) * Math.PI * 2;
            const fall = (age - 0.6) ** 2 * 10;
            p.rect(x + Math.cos(a) * spread, top + Math.sin(a) * spread + fall, size, size, colors[(i + k) % 5]);
            p.px(x + Math.cos(a) * spread * 0.6, top + Math.sin(a) * spread * 0.6 + fall, colors[(i + k + 2) % 5]);
        }
    });
    // the rockets for the name: up, a burst, then every spark flies to its place in the letters
    const burstY = TITLE_TOP + 8;
    ROCKETS.forEach((x, i) => {
        const age = t - TITLE_ROCKETS - i * 0.1;
        if (age > 0 && age < 0.7) p.rect(x, 150 - (150 - burstY) * (age / 0.7), 1, 2, C.cream);
    });
    const pixels = namePixels(p);
    const formed = pixels.every((px) => t - (TITLE_ROCKETS + px.rocket * 0.1 + 0.7) >= 2);
    // a dark edge under the finished letters
    const left = Math.round((W - p.textWidth(TITLE, TITLE_SCALE)) / 2);
    if (formed) p.text(TITLE, left + 1, TITLE_TOP + 1, C.redDark, TITLE_SCALE);
    pixels.forEach((px, i) => {
        const age = t - (TITLE_ROCKETS + px.rocket * 0.1 + 0.7);
        if (age < 0) return;
        const out = {
            x: ROCKETS[px.rocket] + Math.cos(px.angle) * px.reach,
            y: burstY + Math.sin(px.angle) * px.reach,
        };
        let x;
        let y;
        if (age < 0.4) {
            x = ROCKETS[px.rocket] + (out.x - ROCKETS[px.rocket]) * (age / 0.4);
            y = burstY + (out.y - burstY) * (age / 0.4);
        } else {
            const k = ease(clamp((age - 0.4) / 1.6));
            x = out.x + (px.x - out.x) * k;
            y = out.y + (px.y - out.y) * k;
        }
        // once it is in its place it shines in the yellow of the company, now and then a spark is white
        const twinkle = age >= 2 && (Math.floor(t * 8) + i * 7) % 23 === 0;
        const color = age < 2 ? colors[i % 5] : twinkle ? C.white : C.bus;
        p.rect(x, y, TITLE_SCALE, TITLE_SCALE, color);
    });
    // the end: the picture closes, then it starts again with the morning
    p.blinds(clamp((t - (length - 1.2)) / 1.2));
}

const SCENES = [intro, busScene, trainScene, planeScene, shoppingScene, labScene, strikeScene, politicsScene];
// sounds over the music: [seconds in the song, effect, volume]
const CUES = [
    [SCENE + 2.8, "door_chime", 0.5],
    [SCENE + 4.6, "horn_bus", 0.5],
    [SCENE * 2 + 0.6, "horn_train", 0.45],
    [SCENE * 3 + 3.3, "engine_plane", 0.35],
    [SCENE * 4 + 2.2, "ui_coin", 0.4],
    [SCENE * 4 + 3.6, "ui_coin", 0.4],
    [SCENE * 4 + 5.0, "ui_coin", 0.4],
    [SCENE * 5 + 0.6, "build_road", 0.45],
    [SCENE * 5 + 1.2, "build_road", 0.45],
    [SCENE * 5 + 1.8, "build_road", 0.45],
    [SCENE * 5 + 2.4, "build_road", 0.45],
    [SCENE * 5 + 3.8, "build_upgrade", 0.5],
    [SCENE * 6 + 3.6, "paper_rustle", 0.6],
    [SCENE * 7 + 1.2, "ui_coin", 0.4],
    [SCENE * 7 + 5.0, "build_place", 0.6],
];

/**
 * Draws the montage at a time of the song.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} time - Seconds in the song.
 */
export function drawMontage(ctx, time) {
    const p = new Painter(ctx);
    const index = Math.floor(time / SCENE);
    const local = time - index * SCENE;
    if (index < SCENES.length) {
        SCENES[index](p, local);
        const end = SCENE - local;
        p.blinds(Math.max(local < WIPE && index > 0 ? 1 - local / WIPE : 0, end < WIPE ? 1 - end / WIPE : 0));
    } else {
        const start = SCENES.length * SCENE;
        finale(p, time - start, SONG - start);
        p.blinds(time - start < WIPE ? 1 - (time - start) / WIPE : 0);
    }
}

/**
 * The title screen: the montage on a canvas behind the name of the game and the button to play. It follows the
 * song while it plays, before the sound is on it runs on its own clock.
 */
export class TitleScreen {
    frame = null;
    last = 0;

    /**
     * @param {HTMLElement} element
     * @param {Object} options
     * @param {() => number|null} options.songTime - Seconds of the title song, null while it doesn't play.
     * @param {(name: string, volume: number) => void} options.play - Plays an effect.
     * @param {(volume: number) => void} options.fade - Volume of the song 0..1, it fades at its end.
     * @param {() => void} options.onPlay - The player wants to play.
     */
    constructor(element, {songTime, play, fade, onPlay}) {
        this.element = element;
        this.songTime = songTime;
        this.play = play;
        this.fade = fade;
        this.canvas = element.querySelector("canvas");
        this.canvas.width = W;
        this.canvas.height = H;
        this.ctx = this.canvas.getContext("2d");
        this.ctx.imageSmoothingEnabled = false;
        element.querySelector(".title-play").addEventListener("click", () => onPlay());
        this.clock = performance.now();
    }

    get open() {
        return !this.element.classList.contains("hidden");
    }

    start() {
        this.element.classList.remove("hidden");
        const loop = () => {
            this.draw();
            this.frame = requestAnimationFrame(loop);
        };
        this.frame ??= requestAnimationFrame(loop);
    }

    stop() {
        this.element.classList.add("hidden");
        cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    draw() {
        const song = this.songTime();
        const playing = song != null && song > 0;
        this.element.classList.toggle("silent", !playing);
        const time = playing ? song % SONG : ((performance.now() - this.clock) / 1000) % SONG;
        // the sounds of the scenes, each once when the song passes it
        if (playing) {
            for (const [at, name, volume] of CUES) {
                if (this.last < at && time >= at) this.play(name, volume);
            }
        }
        this.last = time;
        if (playing) this.fade(Math.min(clamp(time / FADE_IN), clamp((SONG - time) / FADE_OUT)));
        // the fireworks write the name, the one on top makes room for it
        this.element.classList.toggle("finale", time >= SCENES.length * SCENE + TITLE_ROCKETS);
        drawMontage(this.ctx, time);
    }
}
