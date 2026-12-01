// Pixel portraits of the staff, put together from the parts of their look (see LOOKS in shared/staff.js):
// a cube head with a top and a side face like the characters, big round eyes, hair, beard, glasses, a hat
// and the top they wear. 32 x 40 pixels.

const W = 32;
const H = 40;
const OUTLINE = "#05060c";
const WHITE = "#f1f1f1";
const SKINS = ["#f6d7b8", "#f0c29a", "#d9a173", "#b8774b", "#8d5534", "#5e3720"];
const HAIR_COLORS = ["#2a1a14", "#5a3620", "#8a5a32", "#d8b060", "#e8e0c8", "#b8b8c4", "#c84a2a", "#3a5fb5"];
const TOP_COLORS = ["#2f6fb5", "#c83c3c", "#4f8a3c", "#ffbf3c", "#2c2c34", "#8c97c2", "#a8513a", "#5be8c4"];
// the head: front from (5, 8) to (22, 22), the top face goes back to the right
const HEAD = {x0: 5, y0: 8, x1: 22, y1: 22};
const COVERING = [1, 2, 3, 6, 7];

function shade(hex, factor) {
    const value = parseInt(hex.slice(1), 16);
    const channel = (shift) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 255) * factor)));
    return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

class Pixels {
    constructor(w = W, h = H) {
        this.w = w;
        this.h = h;
        this.cells = new Array(w * h).fill(null);
    }

    px(x, y, color) {
        if (x >= 0 && x < this.w && y >= 0 && y < this.h) this.cells[y * this.w + x] = color;
    }

    rect(x0, y0, x1, y1, color) {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.px(x, y, color);
    }

    /** A dark line around everything, like the other pixel pictures. */
    outline() {
        const {w, h} = this;
        const copy = [...this.cells];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (copy[y * w + x] != null) continue;
                const near = [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                ].some(([dx, dy]) => {
                    const c =
                        x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h ? copy[(y + dy) * w + x + dx] : null;
                    return c != null && c !== OUTLINE;
                });
                if (near) this.cells[y * w + x] = OUTLINE;
            }
        }
    }

    /** Paints the pixels into a canvas context at a place. */
    paint(context, left, top) {
        for (let y = 0; y < this.h; y++) {
            for (let x = 0; x < this.w; x++) {
                const color = this.cells[y * this.w + x];
                if (color == null) continue;
                context.fillStyle = color;
                context.fillRect(left + x, top + y, 1, 1);
            }
        }
    }
}

function body(p, look) {
    const color = TOP_COLORS[look.topColor];
    p.rect(7, 23, 21, 36, color);
    p.rect(8, 37, 12, 38, shade(color, 0.6));
    p.rect(16, 37, 20, 38, shade(color, 0.6));
    p.rect(4, 25, 6, 33, shade(color, 0.85));
    p.rect(22, 25, 24, 33, shade(color, 0.85));
    if (look.top === 1) p.rect(11, 23, 17, 25, WHITE);
    if (look.top === 2) {
        // uniform: white shirt and a tie
        p.rect(12, 23, 16, 30, WHITE);
        p.rect(14, 24, 14, 29, "#a8302a");
    }
    if (look.top === 3) p.rect(12, 24, 16, 34, shade(color, 0.7));
    if (look.top === 4) {
        // hoodie with a pocket
        p.rect(10, 30, 18, 33, shade(color, 0.8));
        p.rect(9, 22, 19, 23, shade(color, 0.8));
    }
}

function head(p, skin) {
    const {x0, y0, x1, y1} = HEAD;
    p.rect(x0, y0, x1, y1, skin);
    for (let i = 0; i < 3; i++) {
        p.rect(x0 + 1 + i, y0 - 1 - i, x1 + 1 + i, y0 - 1 - i, shade(skin, 1.1));
        p.rect(x1 + 1 + i, y0 - i, x1 + 1 + i, y1 - i, shade(skin, 0.75));
    }
}

function hair(p, look) {
    const color = HAIR_COLORS[look.hairColor];
    const top = shade(color, 1.15);
    switch (look.hair) {
        case 0:
            return;
        case 1:
            // short
            p.rect(5, 8, 22, 9, color);
            break;
        case 2:
            // long at the sides
            p.rect(5, 8, 22, 9, color);
            p.rect(5, 10, 6, 20, color);
            p.rect(21, 10, 22, 20, color);
            break;
        case 3:
            // bun on top
            p.rect(5, 8, 22, 9, color);
            p.rect(11, 1, 17, 4, color);
            break;
        case 4:
            // spikes
            for (let x = 6; x <= 21; x += 3) p.rect(x, 3, x + 1, 9, color);
            break;
        case 5:
            // curls around the head
            for (let x = 4; x <= 23; x += 2) p.rect(x, 6, x + 1, 9, color);
            p.rect(4, 10, 5, 14, color);
            p.rect(22, 10, 23, 14, color);
            break;
        case 6:
            // side parting
            p.rect(5, 8, 22, 10, color);
            p.rect(5, 11, 9, 12, color);
            break;
        case 7:
            // ponytail
            p.rect(5, 7, 22, 9, color);
            p.rect(25, 9, 27, 18, color);
            break;
        default:
            // mohawk
            p.rect(12, 1, 15, 9, color);
    }
    // hair that covers the head also covers its top face
    if (COVERING.includes(look.hair)) {
        for (let i = 0; i < 3; i++) p.rect(HEAD.x0 + 1 + i, HEAD.y0 - 1 - i, HEAD.x1 + 1 + i, HEAD.y0 - 1 - i, top);
    }
}

function face(p, look, skin) {
    const eyes = [8, 14];
    for (const ex of eyes) {
        if (look.eyes === 3) {
            // closed, happy
            p.rect(ex, 13, ex + 4, 13, OUTLINE);
            continue;
        }
        p.rect(ex, 11, ex + 4, 15, WHITE);
        for (const [cx, cy] of [
            [ex, 11],
            [ex + 4, 11],
            [ex, 15],
            [ex + 4, 15],
        ]) {
            p.px(cx, cy, skin);
        }
        // where the person looks: left, right or ahead
        const pupil = look.eyes === 1 ? 1 : look.eyes === 2 ? 3 : 2;
        p.rect(ex + pupil, 13, ex + pupil + 1, 14, OUTLINE);
    }
    if (look.brows > 0) {
        const color = shade(HAIR_COLORS[look.hairColor], 0.8);
        for (const ex of eyes) p.rect(ex, look.brows === 1 ? 10 : 9, ex + 4, look.brows === 1 ? 10 : 9, color);
    }
    if (look.glasses > 0) {
        const color = look.glasses === 1 ? OUTLINE : "#ffbf3c";
        for (const ex of [7, 14]) {
            p.rect(ex, 10, ex + 5, 10, color);
            p.rect(ex, 16, ex + 5, 16, color);
            p.rect(ex, 10, ex, 16, color);
            p.rect(ex + 5, 10, ex + 5, 16, color);
        }
    }
    const mouth = shade(skin, 0.45);
    if (look.mouth === 0) p.rect(12, 19, 15, 19, mouth);
    if (look.mouth === 1) {
        p.rect(11, 18, 11, 18, mouth);
        p.rect(16, 18, 16, 18, mouth);
        p.rect(12, 19, 15, 19, mouth);
    }
    if (look.mouth === 2) p.rect(12, 18, 15, 20, shade(skin, 0.35));
    if (look.mouth === 3) p.rect(13, 19, 14, 19, mouth);
    if (look.beard > 0) {
        const color = HAIR_COLORS[look.hairColor];
        if (look.beard === 1) p.rect(10, 17, 17, 17, color);
        if (look.beard === 2) {
            p.rect(6, 18, 21, 22, color);
            p.rect(12, 19, 15, 19, shade(skin, 0.45));
        }
        if (look.beard === 3) p.rect(11, 20, 16, 22, color);
    }
}

function hat(p, look) {
    if (look.hat === 0) return;
    const color = look.hat === 3 ? "#1a1a20" : TOP_COLORS[(look.topColor + 3) % TOP_COLORS.length];
    if (look.hat === 1) {
        // cap with a visor
        p.rect(5, 4, 22, 9, color);
        p.rect(3, 9, 12, 10, shade(color, 0.7));
    } else if (look.hat === 2) {
        // beanie
        p.rect(5, 3, 22, 9, color);
        p.rect(12, 1, 15, 2, shade(color, 1.2));
    } else if (look.hat === 3) {
        // pilot's cap with a golden band
        p.rect(4, 4, 23, 8, color);
        p.rect(4, 8, 23, 9, "#ffbf3c");
    } else {
        p.rect(5, 7, 22, 8, color);
    }
}

/**
 * Draws a person on a canvas, 32 x 40 pixels (the canvas is scaled with CSS).
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Object} look - See LOOKS in shared/staff.js.
 */
export function drawPortrait(canvas, look) {
    const p = new Pixels();
    const skin = SKINS[look.skin];
    body(p, look);
    p.rect(4, 34, 6, 35, skin);
    p.rect(22, 34, 24, 35, skin);
    head(p, skin);
    hair(p, look);
    face(p, look, skin);
    hat(p, look);
    p.outline();
    canvas.width = W;
    canvas.height = H;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, W, H);
    p.paint(context, 0, 0);
    return canvas;
}

// The same people small and whole for the city: 12 x 18 pixels with the outline, the same cube head, the
// top they wear and legs that walk. Frames: standing, two steps, from the front and from the back, and
// sitting (only head and shoulders, for the windows of the vehicles).
export const WALKER = {
    width: 12,
    height: 18,
    frames: ["front", "front1", "front2", "back", "back1", "back2", "seated"],
};
const PANTS = ["#2c3a63", "#3a3d4a", "#5a4632", "#1c1a22"];

function walkerHair(p, look, back) {
    const color = HAIR_COLORS[look.hairColor];
    const top = shade(color, 1.15);
    const hair = look.hair;
    if (hair === 0) return;
    if (hair === 8) {
        // mohawk
        p.rect(5, 0, 6, 3, color);
        return;
    }
    if (hair === 4) {
        for (const x of [3, 5, 7]) p.rect(x, 1, x, 3, color);
        return;
    }
    p.rect(4, 2, 8, 2, top);
    p.rect(3, 3, 7, 3, color);
    if (back) p.rect(3, 4, 7, hair === 2 || hair === 5 ? 8 : 6, color);
    if (hair === 2 || hair === 5) {
        p.rect(3, 4, 3, 8, color);
        p.rect(7, 4, 7, 8, color);
    }
    if (hair === 3) p.rect(5, 0, 6, 1, color);
    if (hair === 7) p.rect(back ? 5 : 9, 4, back ? 5 : 9, back ? 9 : 7, color);
    if (hair === 6) p.rect(3, 4, 4, 4, color);
}

function walkerHat(p, look) {
    if (look.hat === 0) return;
    const color = look.hat === 3 ? "#1a1a20" : TOP_COLORS[(look.topColor + 3) % TOP_COLORS.length];
    p.rect(3, 1, 8, 3, color);
    if (look.hat === 1) p.rect(2, 4, 4, 4, shade(color, 0.7));
    if (look.hat === 2) p.px(5, 0, shade(color, 1.2));
    if (look.hat === 3) p.rect(3, 3, 8, 3, "#ffbf3c");
}

function walkerFrame(look, frame) {
    const p = new Pixels(WALKER.width, WALKER.height);
    const skin = SKINS[look.skin];
    const back = frame.startsWith("back");
    const step = frame.endsWith("1") ? 1 : frame.endsWith("2") ? -1 : 0;
    const color = TOP_COLORS[look.topColor];
    // head: front face, the top face going back to the right and the side face
    p.rect(3, 3, 7, 8, skin);
    p.rect(4, 2, 8, 2, shade(skin, 1.1));
    p.rect(8, 3, 8, 7, shade(skin, 0.75));
    if (!back) {
        if (look.glasses > 0) p.rect(3, 5, 7, 5, look.glasses === 1 ? OUTLINE : "#ffbf3c");
        p.px(4, 5, OUTLINE);
        p.px(6, 5, OUTLINE);
        if (look.beard > 0) p.rect(4, 7, 6, 8, HAIR_COLORS[look.hairColor]);
    }
    walkerHair(p, look, back);
    walkerHat(p, look);
    // the top and the arms that swing while walking
    p.rect(3, 9, 7, 12, color);
    if (look.top === 2 && !back) p.rect(5, 9, 5, 11, WHITE);
    p.rect(2, 9 + Math.max(step, 0), 2, 11 + Math.max(step, 0), shade(color, 0.85));
    p.rect(8, 9 + Math.max(-step, 0), 8, 11 + Math.max(-step, 0), shade(color, 0.85));
    p.px(2, 12 + Math.max(step, 0), skin);
    p.px(8, 12 + Math.max(-step, 0), skin);
    if (frame === "seated") {
        // only the head and the shoulders are seen through a window
        for (let y = 12; y < WALKER.height; y++) p.rect(0, y, WALKER.width - 1, y, null);
        p.outline();
        return p;
    }
    // legs: the one in front is longer, the shoes are dark
    const pants = PANTS[(look.top + look.skin) % PANTS.length];
    const left = 15 + (step > 0 ? 1 : 0) - (step < 0 ? 1 : 0);
    const right = 15 + (step < 0 ? 1 : 0) - (step > 0 ? 1 : 0);
    p.rect(3, 13, 4, left - 1, pants);
    p.rect(6, 13, 7, right - 1, pants);
    p.rect(3, left, 4, left, OUTLINE);
    p.rect(6, right, 7, right, OUTLINE);
    p.outline();
    return p;
}

/**
 * Draws the people of the city into one picture: a row per look, a column per frame (WALKER.frames).
 *
 * @param {Object[]} looks
 * @returns {HTMLCanvasElement}
 */
export function drawWalkers(looks) {
    const canvas = document.createElement("canvas");
    canvas.width = WALKER.width * WALKER.frames.length;
    canvas.height = WALKER.height * looks.length;
    const context = canvas.getContext("2d");
    looks.forEach((look, row) => {
        WALKER.frames.forEach((frame, column) => {
            walkerFrame(look, frame).paint(context, column * WALKER.width, row * WALKER.height);
        });
    });
    return canvas;
}
