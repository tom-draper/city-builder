import type { PlaneKind } from "../sim/planes";
import type { VehicleKind } from "../sim/traffic";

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

export const CAR_COLOURS = ["#e2483d", "#2f7fd1", "#f4f1e6", "#f2b632", "#2f9e63", "#39424c", "#8fc7d8", "#e8793a"];
export const GLASS = "#2b3a49";

/** The colours of a vehicle from its front bumper back. */
export function vehicle(kind: VehicleKind, colour: number): string[] {
    const body = CAR_COLOURS[colour];
    if (kind === "taxi") return ["#f7c531", GLASS, "#f7c531"];
    if (kind === "van") return [body, GLASS, "#f7f4ea", "#f7f4ea"];
    if (kind === "lorry") return [body, GLASS, "#d9d4c5", "#ece7d8", "#d9d4c5"];
    if (kind === "bus") return [GLASS, "#d8342b", "#ffe9c4", "#d8342b", "#ffe9c4", "#d8342b"];
    return [body, GLASS, body];
}

export const TRACTOR = sprite(["kk.k.", "drgrn", "kk.k."], { k: "#2c2a28", d: "#8a6a4a", r: "#c8372d", g: GLASS, n: "#e2483d" });

export const BOAT = sprite([".hhh.", "hdnhh", ".hhh."], { h: "#f7f4ea", d: "#b98a5a", n: "#e2483d" });

export const SHEEP = sprite(["wwk"], { w: "#fbf8ee", k: "#4a4440" });
export const COW = sprite(["wkwb"], { w: "#f3ede2", k: "#4a3a33", b: "#9a6b4c" });

export const BIRD = [sprite(["x.x", ".x."], { x: "#ffffff" }).right, sprite(["...", "xxx"], { x: "#ffffff" }).right];
export const BIRD_SHADOW = sprite(["...", "xxx"], { x: "#000000" }).right;

export const HEADINGS = 16;

/** A square sprite turned to every heading, in steps of a sixteenth of a turn, starting to the right and going clockwise. */
export function turned(rows: string[], colours: Record<string, string>): HTMLCanvasElement[] {
    const n = rows.length;
    const middle = n / 2;
    // Room for the corners once it is turned, keeping the centre on the same half pixel.
    const pad = Math.ceil(n * 0.21);
    const size = n + pad * 2;
    return Array.from({ length: HEADINGS }, (_, k) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d")!;
        const angle = (k / HEADINGS) * Math.PI * 2;
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                // Each pixel takes the colour that covers most of it, so thin wings survive the turn.
                const votes = new Map<string, number>();
                for (let s = 0; s < 9; s++) {
                    const dx = x + ((s % 3) + 0.5) / 3 - size / 2;
                    const dy = y + (((s / 3) | 0) + 0.5) / 3 - size / 2;
                    const c = rows[Math.floor(dy * cos - dx * sin + middle)]?.[Math.floor(dx * cos + dy * sin + middle)];
                    if (c && colours[c]) votes.set(c, (votes.get(c) ?? 0) + 1);
                }
                const [best] = [...votes].sort((a, b) => b[1] - a[1]);
                if (!best || [...votes.values()].reduce((a, b) => a + b) < 4) continue;
                ctx.fillStyle = colours[best[0]];
                ctx.fillRect(x, y, 1, 1);
            }
        }
        return canvas;
    });
}

export function heading(angle: number): number {
    return ((Math.round((angle / (Math.PI * 2)) * HEADINGS) % HEADINGS) + HEADINGS) % HEADINGS;
}

// Planes face right. b is the body, a the accent, w the wing, d the wing in shade, e an engine, g glass.
const PLANE_ROWS: Record<PlaneKind, string[]> = {
    prop: [
        "....w..",
        "....w..",
        "a...w..",
        "abbagbe",
        "a...d..",
        "....d..",
        "....d..",
    ],
    biplane: [
        "...ww..",
        "...ww..",
        "a..ww..",
        "abbkabe",
        "a..dd..",
        "...dd..",
        "...dd..",
    ],
    jet: [
        "..w....",
        "a.ww...",
        "ae.ww..",
        "abbabgb",
        "ae.dd..",
        "a.dd...",
        "..d....",
    ],
    turboprop: [
        "....w....",
        "....w....",
        "....wwe..",
        "a...ww...",
        "aabsbsbgb",
        "a...dd...",
        "....dde..",
        "....d....",
        "....d....",
    ],
    airliner: [
        "....w......",
        "....ww.....",
        ".....ww....",
        "a....wwe...",
        "aa....ww...",
        "aabsbsbsbgb",
        "aa....dd...",
        "a....dde...",
        ".....dd....",
        "....dd.....",
        "....d......",
    ],
};

type Livery = { b: string; a: string; w: string; d: string };
const white = { b: "#ffffff", w: "#eef2f5", d: "#cfd7de" };
const LIVERIES: Record<PlaneKind, Livery[]> = {
    prop: [
        { ...white, a: "#e2483d" },
        { b: "#f7c531", a: "#2c4a63", w: "#f7c531", d: "#d9a51c" },
        { ...white, a: "#2f7fd1" },
        { b: "#e2483d", a: "#ffffff", w: "#ffffff", d: "#d5dbe2" },
        { b: "#3f9a6a", a: "#f7f4ea", w: "#3f9a6a", d: "#2f7a52" },
    ],
    biplane: [
        { b: "#c8372d", a: "#f7f4ea", w: "#e2483d", d: "#b3322a" },
        { b: "#2746c9", a: "#f7c531", w: "#f7c531", d: "#d9a51c" },
        { b: "#6b4a33", a: "#e8d6b3", w: "#e8d6b3", d: "#c9b48c" },
        { b: "#2f7a52", a: "#f2a32b", w: "#f4f1e6", d: "#d2ccba" },
        { b: "#39424c", a: "#e2483d", w: "#8fc7d8", d: "#6fa6b8" },
    ],
    jet: [
        { ...white, a: "#39424c" },
        { b: "#39424c", a: "#e0b354", w: "#4d5864", d: "#333c46" },
        { ...white, a: "#7c2f45" },
        { b: "#dfe6ea", a: "#2746c9", w: "#c7d1d8", d: "#a9b6bf" },
        { b: "#24344f", a: "#f4f1e6", w: "#324667", d: "#1f2d45" },
    ],
    turboprop: [
        { ...white, a: "#1f9aa8" },
        { ...white, a: "#e8793a" },
        { b: "#f7c531", a: "#e2483d", w: "#f4f1e6", d: "#d2ccba" },
        { ...white, a: "#2f9e63" },
        { b: "#8fc7d8", a: "#24344f", w: "#eef2f5", d: "#cfd7de" },
    ],
    airliner: [
        { ...white, a: "#e2483d" },
        { ...white, a: "#2746c9" },
        { b: "#f2a32b", a: "#7c2f45", w: "#eef2f5", d: "#cfd7de" },
        { b: "#dff1ea", a: "#2f9e63", w: "#eef2f5", d: "#cfd7de" },
        { b: "#3b2a63", a: "#f08bb0", w: "#e4e2ee", d: "#c3bfd6" },
    ],
};

/** Every plane by kind, livery and heading. */
export const PLANES = Object.fromEntries(
    Object.entries(PLANE_ROWS).map(([kind, rows]) => [
        kind,
        LIVERIES[kind as PlaneKind].map((l) => turned(rows, { ...l, e: "#5a646e", g: GLASS, k: "#3a2c22", s: "#8fb6cf" })),
    ]),
) as Record<PlaneKind, HTMLCanvasElement[][]>;

export const PLANE_SHADOWS = Object.fromEntries(
    Object.entries(PLANE_ROWS).map(([kind, rows]) => [kind, turned(rows, Object.fromEntries([..."bawdegks"].map((c) => [c, "#000"])))]),
) as Record<PlaneKind, HTMLCanvasElement[]>;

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
