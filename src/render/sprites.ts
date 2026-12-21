import { css, hex, mix, shade } from "./colour";

export type Facing = "right" | "down" | "left" | "up";
export type Sprite = Record<Facing, HTMLCanvasElement>;

/** Builds a sprite from rows of characters facing right, plus its three rotations. */
export function sprite(rows: string[], colours: Record<string, string>): Sprite {
    const h = rows.length;
    const w = rows[0].length;
    const draw = (cw: number, ch: number, place: (x: number, y: number) => [number, number]) => {
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d")!;
        rows.forEach((row, y) => {
            [...row].forEach((c, x) => {
                if (!colours[c]) return;
                ctx.fillStyle = colours[c];
                ctx.fillRect(...place(x, y), 1, 1);
            });
        });
        return canvas;
    };
    return {
        right: draw(w, h, (x, y) => [x, y]),
        left: draw(w, h, (x, y) => [w - 1 - x, y]),
        down: draw(h, w, (x, y) => [h - 1 - y, x]),
        up: draw(h, w, (x, y) => [y, w - 1 - x]),
    };
}

export function facing(dx: number, dy: number): Facing {
    return dx > 0 ? "right" : dx < 0 ? "left" : dy > 0 ? "down" : "up";
}

const CAR_COLOURS = ["#e2483d", "#2f7fd1", "#f4f1e6", "#f2b632", "#2f9e63", "#39424c", "#8fc7d8", "#e8793a"];
const GLASS = "#2b3a49";

export const CARS = CAR_COLOURS.map((b) =>
    sprite(["bbbbbb", "brrgbl", "brrgbl", "dddddd"], { b, r: css(mix(hex(b), hex("#ffffff"), 0.3)), d: css(shade(hex(b), 0.72)), g: GLASS, l: "#fff6cf" }),
);
export const VANS = CAR_COLOURS.map((b) =>
    sprite(["wwwwwbb", "wwwwwgl", "wwwwwgl", "dddddbb"], { b, w: "#f7f4ea", d: "#c9c6bb", g: GLASS, l: "#fff6cf" }),
);

export const BOAT = sprite(
    [".hhhhhh..", "hddcchhh.", "hdncchhrh", "hddcchhh.", ".hhhhhh.."],
    { h: "#f7f4ea", d: "#b98a5a", n: "#e2483d", c: "#2f5f86", r: "#e2483d" },
);

export const SHEEP = sprite([".www.", "wwwwk", "wwwwk", ".k.k."], { w: "#fbf8ee", k: "#4a4440" });
export const COW = sprite(["wwkkw.", "wkkwwb", "wwwwwb", "k...k."], { w: "#f3ede2", k: "#4a3a33", b: "#9a6b4c" });

export const BIRD = [
    sprite(["x...x", ".x.x.", "..x.."], { x: "#ffffff" }).right,
    sprite([".....", "xx.xx", "..x.."], { x: "#ffffff" }).right,
];
export const BIRD_SHADOW = sprite([".....", "xxxxx", "..x.."], { x: "#000000" }).right;

const PLANE_ROWS = [
    ".....ww........",
    ".....www.......",
    "......www......",
    "......www......",
    "c......www.....",
    "cc.....www.....",
    "ccwwwwwwwwwwww.",
    "ccwsswsswsswggw",
    "ccwwwwwwwwwwww.",
    "cc.....ddd.....",
    "c......ddd.....",
    "......ddd......",
    "......ddd......",
    ".....ddd.......",
    ".....dd........",
];
export const PLANES = ["#e2483d", "#2746c9", "#2f9e63", "#f2a32b"].map((c) =>
    sprite(PLANE_ROWS, { c, w: "#ffffff", d: "#d5dbe2", s: "#8fb6cf", g: GLASS }),
);
export const PLANE_SHADOW = sprite(PLANE_ROWS, { c: "#000", w: "#000", d: "#000", s: "#000", g: "#000" });

export const SHIRTS = ["#e2483d", "#2f7fd1", "#f2b632", "#2f9e63", "#f4f1e6", "#a64fb0", "#39424c", "#f08bb0"];
export const SKINS = ["#f3cfa8", "#d9a173", "#a86f47", "#6d452d"];

/** A soft round glow for the light map. */
export function glow(colour: string): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgba(${colour},1)`);
    g.addColorStop(0.35, `rgba(${colour},0.5)`);
    g.addColorStop(1, `rgba(${colour},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return canvas;
}
