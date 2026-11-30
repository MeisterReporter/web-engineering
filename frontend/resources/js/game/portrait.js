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
    constructor() {
        this.cells = new Array(W * H).fill(null);
    }

    px(x, y, color) {
        if (x >= 0 && x < W && y >= 0 && y < H) this.cells[y * W + x] = color;
    }

    rect(x0, y0, x1, y1, color) {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.px(x, y, color);
    }

    /** A dark line around everything, like the other pixel pictures. */
    outline() {
        const copy = [...this.cells];
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (copy[y * W + x] != null) continue;
                const near = [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                ].some(([dx, dy]) => {
                    const c =
                        x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H ? copy[(y + dy) * W + x + dx] : null;
                    return c != null && c !== OUTLINE;
                });
                if (near) this.cells[y * W + x] = OUTLINE;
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
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const color = p.cells[y * W + x];
            if (color == null) continue;
            context.fillStyle = color;
            context.fillRect(x, y, 1, 1);
        }
    }
    return canvas;
}
