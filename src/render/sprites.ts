import type { BoatKind } from "../sim/boats";
import type { PlaneKind } from "../sim/planes";
import type { VehicleKind } from "../sim/traffic";
import type { AnimalKind, BirdKind } from "../sim/wildlife";
import type { WildKind } from "../sim/wilds";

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

export const DOGS = ["#e8d6b3", "#6b4a33", "#2f2a2a", "#c98a4b", "#fbf8ee"];
export const CATS = ["#e08a3c", "#3a3638", "#a7a3a0", "#fbf8ee"];

/** Each kind of animal, grown and young. */
export const ANIMALS: Record<AnimalKind | WildKind, [Sprite, Sprite]> = {
    sheep: [sprite(["wwk"], { w: "#fbf8ee", k: "#4a4440" }), sprite(["wk"], { w: "#ffffff", k: "#6b625c" })],
    cow: [sprite(["wkwb"], { w: "#f3ede2", k: "#4a3a33", b: "#9a6b4c" }), sprite(["wb"], { w: "#f3ede2", b: "#9a6b4c" })],
    rabbit: [sprite(["wb"], { w: "#fffaf0", b: "#7d6248" }), sprite(["b"], { b: "#a08466" })],
    deer: [sprite(["...a", "wbbh"], { a: "#6b4a30", w: "#fff6e6", b: "#a9683a", h: "#8a5230" }), sprite(["wbh"], { w: "#fff6e6", b: "#c48a55", h: "#a9683a" })],
    fox: [sprite(["wook"], { w: "#fff6e6", o: "#e0702a", k: "#4a2c1c" }), sprite(["ok"], { o: "#e0702a", k: "#4a2c1c" })],
    horse: [sprite(["...h", "tbb."], { h: "#5e3b22", t: "#3a2415", b: "#8a5a35" }), sprite(["bh"], { h: "#6f4829", b: "#a3714a" })],
};

/** A bird in the air, wings up then wings level. */
const wings = (body: string, tip: string) => [
    sprite(["t.t", ".b."], { b: body, t: tip }).right,
    sprite(["...", "tbt"], { b: body, t: tip }).right,
];
export const BIRDS: Record<BirdKind, HTMLCanvasElement[]> = {
    songbird: [sprite(["x"], { x: "#2f2a33" }).right, sprite(["xx"], { x: "#2f2a33" }).right],
    gull: wings("#ffffff", "#c9d2da"),
    goose: wings("#6f6254", "#4b423a"),
    duck: wings("#5f7d4a", "#6b5a48"),
};
export const BIRD_SHADOW = sprite(["xx"], { x: "#000000" }).right;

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

// Boats face right. h is the hull, d the deck, a the accent, w a cabin or white paint, g glass, and digits are cargo.
const BOAT_ROWS: Record<BoatKind, string[]> = {
    rowing: [
        ".hhh.",
        "hdddh",
        ".hhh.",
    ],
    sail: [
        ".hhhh..",
        "haddddh",
        ".hhhh..",
    ],
    motor: [
        ".hhhhh.",
        "kddgahh",
        ".hhhhh.",
    ],
    fishing: [
        ".hhhhh.",
        "hdkwgah",
        ".hhhhh.",
    ],
    ferry: [
        ".hhhhhhhhh.",
        "hddwwwwwddh",
        "hddggwaaddh",
        "hddwwwwwddh",
        ".hhhhhhhhh.",
    ],
    cargo: [
        ".hhhhhhhhhhhhhhhhhh..",
        "hwwwd11d23d41d32d1hh.",
        "hakwg33d12d24d13d2dhh",
        "hwwwd24d41d13d22d3hh.",
        ".hhhhhhhhhhhhhhhhhh..",
    ],
    liner: [
        ".hhoohoohoohoohhhhh..",
        "hwwwwwwwwwwwwwwwwhhh.",
        "hdpppdwakwakwdpdwwghh",
        "hwwwwwwwwwwwwwwwwhhh.",
        ".hhoohoohoohoohhhhh..",
    ],
};

type Paint = { h: string; d: string; a: string };
const TIMBER = "#b98a5a";
const HULLS: Record<BoatKind, Paint[]> = {
    rowing: [
        { h: "#f7f4ea", d: TIMBER, a: "#8a6a4a" },
        { h: "#8a4f2f", d: "#c79a6a", a: "#6d3c22" },
        { h: "#2f9e63", d: TIMBER, a: "#f7f4ea" },
        { h: "#e2483d", d: TIMBER, a: "#f7f4ea" },
        { h: "#24344f", d: TIMBER, a: "#f2b632" },
    ],
    sail: [
        { h: "#f7f4ea", d: TIMBER, a: "#ffffff" },
        { h: "#24344f", d: "#c79a6a", a: "#e2483d" },
        { h: "#8a4f2f", d: "#d9b98a", a: "#f3e2bd" },
        { h: "#f7f4ea", d: "#8fc7d8", a: "#2f7fd1" },
        { h: "#7c2f45", d: TIMBER, a: "#f2b632" },
    ],
    motor: [
        { h: "#ffffff", d: "#d8c3a0", a: "#e2483d" },
        { h: "#24344f", d: "#f4f1e6", a: "#8fc7d8" },
        { h: "#f2b632", d: "#fff3d0", a: "#39424c" },
        { h: "#ffffff", d: "#c7d1d8", a: "#2746c9" },
        { h: "#c8372d", d: "#f4f1e6", a: "#ffffff" },
    ],
    fishing: [
        { h: "#2f7fd1", d: TIMBER, a: "#e2483d" },
        { h: "#c8372d", d: "#a87b50", a: "#2c4a63" },
        { h: "#2f7a52", d: TIMBER, a: "#f2b632" },
        { h: "#39424c", d: "#a87b50", a: "#e8793a" },
        { h: "#1f9aa8", d: TIMBER, a: "#f7f4ea" },
    ],
    ferry: [
        { h: "#24344f", d: "#cfd7de", a: "#e2483d" },
        { h: "#2f7a52", d: "#cfd7de", a: "#f2b632" },
        { h: "#c8372d", d: "#cfd7de", a: "#24344f" },
        { h: "#2746c9", d: "#cfd7de", a: "#f2b632" },
        { h: "#39424c", d: "#cfd7de", a: "#1f9aa8" },
    ],
    cargo: [
        { h: "#8f2f2a", d: "#6b5148", a: "#f2b632" },
        { h: "#24344f", d: "#4d5864", a: "#e2483d" },
        { h: "#2c3a36", d: "#55645e", a: "#2f9e63" },
        { h: "#39424c", d: "#5a646e", a: "#2f7fd1" },
        { h: "#1f5f74", d: "#4c6b75", a: "#f4f1e6" },
    ],
    liner: [
        { h: "#ffffff", d: "#d8c3a0", a: "#2746c9" },
        { h: "#24344f", d: "#d8c3a0", a: "#e2483d" },
        { h: "#ffffff", d: "#d8c3a0", a: "#e8793a" },
        { h: "#eaf2f4", d: "#c79a6a", a: "#1f9aa8" },
        { h: "#ffffff", d: "#d8c3a0", a: "#7c2f45" },
    ],
};
const BOXES = ["#e2483d", "#2f7fd1", "#2f9e63", "#e8793a", "#f2b632", "#8fc7d8", "#7c2f45"];

/** Pads a sprite with clear rows until it is as tall as it is long, so it can be turned about its middle. */
function square(rows: string[]): string[] {
    const n = rows[0].length;
    const clear = Array.from({ length: (n - rows.length) / 2 }, () => ".".repeat(n));
    return [...clear, ...rows, ...clear];
}

/** Every boat by kind, livery and heading. */
export const BOATS = Object.fromEntries(
    Object.entries(BOAT_ROWS).map(([kind, rows]) => [
        kind,
        HULLS[kind as BoatKind].map((paint, k) => {
            const cargo = Object.fromEntries([1, 2, 3, 4].map((n) => [n, BOXES[(n * 2 + k * 3) % BOXES.length]]));
            return turned(square(rows), { ...paint, ...cargo, w: "#f7f7f2", g: GLASS, k: "#39424c", o: "#e8793a", p: "#4fc3e0" });
        }),
    ]),
) as Record<BoatKind, HTMLCanvasElement[][]>;

export const sailColour = (livery: number): string => HULLS.sail[livery].a;

export const BOAT_SHADOWS = Object.fromEntries(
    Object.entries(BOAT_ROWS).map(([kind, rows]) => [kind, turned(square(rows), Object.fromEntries([..."hdawgkop1234"].map((c) => [c, "#0b2a45"])))]),
) as Record<BoatKind, HTMLCanvasElement[]>;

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
