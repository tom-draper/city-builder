import { type Drawing, drawing, type Paints } from "./buildings";
import { cell, type Cell, parseColour, speckle } from "./cell";
import { M } from "./materials";
import { fractalNoise, hash } from "./random";

const colour = (material: number, value: string): Cell => cell(material, parseColour(value));

const GRASS = colour(M.Grass, "#7cc04b");
const MEADOW = colour(M.Grass, "#8fce5c");
const SAND = colour(M.Sand, "#f1dc9c");
const WET_SAND = colour(M.Sand, "#e5cb84");
const SEA = ["#5cb3ec", "#3d9be0", "#2f86cf", "#2470b5"].map((c) => colour(M.Water, c));
const TAR = colour(M.Road, "#4b4e57");
const LINE = colour(M.Road, "#f4f1e4");
const STRIPE = colour(M.Crossing, "#f4f1e4");
const GAP = colour(M.Crossing, "#4b4e57");
const PAVING = colour(M.Path, "#d3cab6");
const GRAVEL = colour(M.Path, "#e4dccb");
const LAMP = colour(M.Lamp, "#ffe08a");
const HEDGE = colour(M.Hedge, "#3b7a34");
const FENCE = colour(M.Fence, "#c79c64");
const RUNWAY = colour(M.Runway, "#5d6068");
const RUNWAY_LINE = colour(M.Runway, "#f4f1e4");
const JETTY = colour(M.Jetty, "#a9794c");
const JETTY_DARK = colour(M.Jetty, "#8d6239");

const TREES = [
    ["#57a94f", "#3f9447", "#2f7d3b", "#23632f"],
    ["#4d9a52", "#2f7d3b", "#23632f", "#1b4d2a"],
    ["#8bb04a", "#6d9a3a", "#55802f", "#3f6526"],
].map((set) => set.map((c) => colour(M.Tree, c)));
const PETALS = ["#f2c230", "#e8505b", "#f59ac0", "#ffffff", "#a06cd5"].map((c) => colour(M.Flower, c));

const ROOFS = ["#c04a3a", "#a9563b", "#5f6f8f", "#8a5a3c", "#d08a3a", "#4f8a78", "#7c6a8c"];
const WALLS = ["#f0e4c8", "#ffffff", "#e9d3b0", "#d99c7c", "#cfdadd", "#f2c9b0"];
const DOORS = ["#6b3f28", "#2f6f9f", "#b0372f", "#2f7d4b", "#c98a22"];

/** A drawing in progress, with the few tools a hand would use. */
class Sheet {
    readonly cells: Uint32Array;

    constructor(readonly w: number, readonly h: number) {
        this.cells = new Uint32Array(w * h);
    }

    get(x: number, y: number): Cell {
        return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.cells[y * this.w + x] : 0;
    }

    material(x: number, y: number): number {
        return this.get(x, y) >>> 24;
    }

    dot(x: number, y: number, c: Cell): void {
        if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.cells[y * this.w + x] = c;
    }

    box(x: number, y: number, w: number, h: number, c: Cell, rough = false): void {
        for (let ty = y; ty < y + h; ty++) {
            for (let tx = x; tx < x + w; tx++) this.dot(tx, ty, rough ? speckle(c, tx, ty) : c);
        }
    }

    outline(x: number, y: number, w: number, h: number, c: Cell): void {
        this.box(x, y, w, 1, c);
        this.box(x, y + h - 1, w, 1, c);
        this.box(x, y, 1, h, c);
        this.box(x + w - 1, y, 1, h, c);
    }

    /** A round tree, lit from the top left. Only ever grows on open grass. */
    tree(x: number, y: number, r: number): void {
        const set = TREES[Math.floor(hash(x, y, 31) * 2.4)];
        const reach = Math.ceil(r);
        for (let dy = -reach; dy <= reach; dy++) {
            for (let dx = -reach; dx <= reach; dx++) {
                const d = Math.hypot(dx, dy);
                if (d > r + hash(x + dx, y + dy, 32) * 0.5) continue;
                const under = this.material(x + dx, y + dy);
                if (under !== M.Grass && under !== M.Tree) continue;
                const light = (dx + dy) / (r * 2 + 1) + (hash(x + dx, y + dy, 33) - 0.5) * 0.45;
                this.dot(x + dx, y + dy, set[light < -0.3 ? 0 : light < 0.1 ? 1 : light < 0.45 ? 2 : 3]);
            }
        }
    }

    flowers(x: number, y: number, w: number, h: number, density = 0.5): void {
        for (let ty = y; ty < y + h; ty++) {
            for (let tx = x; tx < x + w; tx++) {
                if (this.material(tx, ty) !== M.Grass || hash(tx, ty, 41) > density) continue;
                this.dot(tx, ty, PETALS[Math.floor(hash(tx, ty, 42) * PETALS.length)]);
            }
        }
    }

    /** Puts a building down by its bottom left corner and joins its door to the path below. */
    build(name: Drawing, x: number, bottom: number, paints: Partial<Paints> = {}, pathTo = 0): void {
        const some = (list: string[], salt: number) => list[Math.floor(hash(x, bottom, salt) * list.length)];
        const d = drawing(name, { roof: some(ROOFS, 51), wall: some(WALLS, 52), door: some(DOORS, 53), ...paints });
        const top = bottom - d.h + 1;
        d.cells.forEach((c, i) => {
            if (c) this.dot(x + (i % d.w), top + Math.floor(i / d.w), c);
        });
        if (d.door >= 0) {
            for (let y = bottom + 1; y < pathTo; y++) this.dot(x + d.door, y, speckle(GRAVEL, x + d.door, y));
        }
    }
}

function ground(s: Sheet, seed: number, water: (x: number, y: number) => number): void {
    for (let y = 0; y < s.h; y++) {
        for (let x = 0; x < s.w; x++) {
            const depth = water(x, y);
            const wobble = (hash(x, y, seed + 9) - 0.5) * 0.02;
            let c: Cell;
            if (depth > 0) c = SEA[Math.min(3, Math.floor((depth + wobble) * 14))] ?? SEA[0];
            else if (depth > -0.035) c = WET_SAND;
            else if (depth > -0.085) c = SAND;
            else c = fractalNoise(x / 26, y / 26, seed + 20) + wobble * 4 > 0.55 ? MEADOW : GRASS;
            s.dot(x, y, c >>> 24 === M.Water ? c : speckle(c, x, y));
        }
    }
}

function forest(s: Sheet, seed: number, threshold: number): void {
    for (let y = 1; y < s.h; y += 3) {
        for (let x = 1; x < s.w; x += 3) {
            const n = fractalNoise(x / 34, y / 34, seed + 40);
            const jx = x + Math.floor(hash(x, y, seed + 41) * 3);
            const jy = y + Math.floor(hash(x, y, seed + 42) * 3);
            const lone = hash(x, y, seed + 43) < 0.012;
            if (s.material(jx, jy) === M.Grass && (lone || n + hash(x, y, seed + 44) * 0.08 > threshold)) {
                s.tree(jx, jy, 1.4 + hash(x, y, seed + 45) * 1.6);
            }
        }
    }
}

/** Empty countryside with water, beaches, meadows and woods. */
export function generateLandscape(w: number, h: number, seed: number): Uint32Array {
    const s = new Sheet(w, h);
    ground(s, seed, (x, y) => fractalNoise(x / 62, y / 62, seed) - 0.6);
    forest(s, seed, 0.6);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) if (fractalNoise(x / 12, y / 12, seed + 60) > 0.72) s.flowers(x, y, 1, 1, 0.25);
    }
    return s.cells;
}

const ROAD_W = 5;
const ACROSS = [36, 88, 142];
const DOWN = [72, 146, 226];

function roads(s: Sheet): void {
    const from = DOWN[0];
    for (const y of ACROSS) s.box(from - 2, y - 2, s.w - from + 2, ROAD_W + 4, PAVING, true);
    for (const x of DOWN) s.box(x - 2, 0, ROAD_W + 4, s.h, PAVING, true);
    for (const y of ACROSS) s.box(from, y, s.w - from, ROAD_W, TAR, true);
    for (const x of DOWN) s.box(x, 0, ROAD_W, s.h, TAR, true);
    const mid = ROAD_W >> 1;
    const inside = (v: number, list: number[], pad: number) => list.some((r) => v >= r - pad && v < r + ROAD_W + pad);
    for (const y of ACROSS) {
        for (let x = from + ROAD_W; x < s.w; x++) if (x % 6 < 3 && !inside(x, DOWN, 7)) s.dot(x, y + mid, LINE);
    }
    for (const x of DOWN) {
        for (let y = 0; y < s.h; y++) if (y % 6 < 3 && !inside(y, ACROSS, 7)) s.dot(x + mid, y, LINE);
    }
    // Zebra crossings on two arms of every junction.
    for (const x of DOWN) {
        for (const y of ACROSS) {
            for (let k = 0; k < ROAD_W; k++) {
                s.box(x + ROAD_W + 2, y + k, 3, 1, k % 2 ? GAP : STRIPE);
                s.box(x + k, y - 5, 1, 3, k % 2 ? GAP : STRIPE);
            }
        }
    }
    for (const y of ACROSS) {
        for (let x = from + 18; x < s.w; x += 24) if (!inside(x, DOWN, 4)) s.dot(x, y - 2, LAMP), s.dot(x + 12, y + ROAD_W + 1, LAMP);
    }
    for (const x of DOWN) {
        for (let y = 12; y < s.h; y += 26) if (!inside(y, ACROSS, 4)) s.dot(x - 2, y, LAMP);
    }
}

/** A row of homes with gardens, fronts facing the pavement at `front`. */
function homes(s: Sheet, x0: number, x1: number, front: number): void {
    const kinds: [Drawing, number][] = [["cottage", 10], ["house", 12], ["villa", 16]];
    for (let x = x0; ; ) {
        const [name, width] = kinds[Math.floor(hash(x, front, 71) * kinds.length)];
        if (x + width > x1) break;
        const bottom = front - 4 - Math.floor(hash(x, front, 72) * 2);
        s.flowers(x, bottom + 1, width, 2, 0.45);
        s.build(name, x, bottom, {}, front);
        for (let y = front - 11; y < front - 1; y++) s.dot(x + width + 1, y, speckle(HEDGE, x + width + 1, y));
        if (hash(x, front, 73) < 0.6) s.tree(x + 3 + Math.floor(hash(x, front, 74) * (width - 5)), front - 19, 2.2);
        x += width + 3;
    }
}

function park(s: Sheet, x: number, y: number, w: number, h: number): void {
    s.outline(x, y, w, h, HEDGE);
    const [cx, cy] = [x + w * 0.62, y + h * 0.5];
    for (let ty = y + 1; ty < y + h - 1; ty++) {
        for (let tx = x + 1; tx < x + w - 1; tx++) {
            const d = Math.hypot((tx - cx) / 1.6, ty - cy) + (hash(tx, ty, 81) - 0.5) * 0.8;
            const c = d < 5.5 ? SEA[d < 3 ? 1 : 0] : d < 8 ? GRAVEL : MEADOW;
            s.dot(tx, ty, c >>> 24 === M.Water ? c : speckle(c, tx, ty));
        }
    }
    const gate = x + 9;
    for (let ty = y; ty < y + h; ty++) s.box(gate, ty, 2, 1, PAVING, true);
    s.box(gate, cy | 0, Math.max(1, cx - 12 - gate), 2, PAVING, true);
    s.flowers(x + 2, y + 2, 5, h - 4, 0.6);
    for (const [tx, ty] of [[15, 4], [21, 3], [w - 5, 4], [w - 5, h - 6], [16, h - 5], [w - 14, h - 4]]) s.tree(x + tx, y + ty, 2.6);
}

function airport(s: Sheet): void {
    // The runway, a taxiway beside it with a way on at each end, and somewhere to park by the terminal.
    s.box(240, 1, 76, 7, RUNWAY, true);
    for (const x of [241, 309]) s.box(x, 8, 6, 5, RUNWAY, true);
    s.box(241, 9, 74, 4, RUNWAY, true);
    s.box(250, 13, 56, 11, RUNWAY, true);
    for (let x = 249; x < 307; x++) if (x % 8 < 4) s.dot(x, 4, RUNWAY_LINE);
    for (const x of [242, 310]) for (let y = 2; y < 7; y += 2) s.box(x, y, 4, 1, RUNWAY_LINE);
    for (let x = 250; x < 306; x += 11) s.box(x, 16, 1, 8, RUNWAY_LINE);
    for (let x = 250; x < 308; x += 9) s.dot(x, 8, colour(M.Lamp, "#7ae0ff"));
    s.build("terminal", 264, 33, { roof: "#7f90a0", wall: "#e9eef0", door: "#2c4a63" }, 34);
    for (const x of [243, 254, 299, 305, 311]) s.tree(x, 28, 2.3);
}

function farm(s: Sheet): void {
    s.build("barn", 238, 166);
    s.outline(236, 167, 42, 28, FENCE);
    const rows: [number, number, string, string][] = [
        [284, 154, "#d9b84a", "#b9973a"],
        [284, 176, "#9fc13d", "#7f9f30"],
    ];
    for (const [x, y, light, dark] of rows) {
        for (let ty = y; ty < y + 18; ty++) {
            for (let tx = x; tx < 318; tx++) s.dot(tx, ty, speckle(ty % 3 === 2 ? colour(M.Soil, "#9a6b41") : colour(M.Flower, tx % 5 ? light : dark), tx, ty));
        }
    }
    s.build("house", 262, 164, { roof: "#8a5a3c", wall: "#ffffff" });
}

/** Clears the woods out of the farm's fence, but for a little shade. */
function paddock(s: Sheet): void {
    for (let y = 168; y < 194; y++) {
        for (let x = 237; x < 277; x++) if (s.material(x, y) === M.Tree) s.dot(x, y, speckle(GRASS, x, y));
    }
    s.box(246, 167, 3, 1, speckle(GRASS, 0, 0));
    s.tree(269, 187, 2.8);
    s.tree(242, 189, 2.2);
}

/** The city that greets a new visitor. Every pixel of it can be redrawn. */
export function generateTown(w: number, h: number): Uint32Array {
    const s = new Sheet(w, h);
    const shore = (y: number) => 40 + fractalNoise(3, y / 30, 5) * 26 - 13;
    ground(s, 5, (x, y) => (shore(y) - x) / 110);
    roads(s);
    airport(s);

    // Along the coast.
    s.box(66, 60, 4, 2, PAVING, true);
    for (const y of [70, 118]) {
        const end = Math.round(shore(y)) + 6;
        for (let x = end - 24; x < end; x++) s.box(x, y, 1, 3, x % 3 ? JETTY : JETTY_DARK);
        s.box(end, y + 1, 70 - end, 1, GRAVEL, true);
        s.box(end - 24, y - 3, 3, 9, JETTY);
    }

    // Top left and top middle: homes.
    homes(s, 83, 142, ACROSS[0] - 2);
    homes(s, 157, 222, ACROSS[0] - 2);

    // Middle: shops, flats, a church and a park.
    const row = ACROSS[1] - 2;
    s.build("shop", 84, row - 2, { roof: "#8d99a6", door: "#d8453e" }, row);
    s.build("shop", 102, row - 2, { roof: "#a59a88", door: "#2f7d4b" }, row);
    s.build("shop", 120, row - 2, { roof: "#8d99a6", door: "#c98a22" }, row);
    homes(s, 83, 142, ACROSS[0] + ROAD_W + 24);
    s.box(83, ACROSS[0] + ROAD_W + 24, 61, 2, PAVING, true);
    s.build("tower", 158, row - 3, { roof: "#6f7f90", wall: "#dfe6ea", door: "#2c4a63" }, row);
    s.build("flats", 174, row - 3, { roof: "#9a8f86", wall: "#d98f6c" }, row);
    s.build("tower", 192, row - 3, { roof: "#8a7a72", wall: "#f0dcc0", door: "#6b3f28" }, row);
    s.build("flats", 208, row - 3, { roof: "#7f90a0", wall: "#f0e4c8" }, row);
    homes(s, 237, 318, row);
    homes(s, 237, 318, ACROSS[0] + ROAD_W + 22);
    s.box(237, ACROSS[0] + ROAD_W + 22, 83, 2, PAVING, true);

    // Lower middle.
    const low = ACROSS[2] - 2;
    park(s, 157, 100, 66, 38);
    s.build("church", 88, 116, { roof: "#5f6f8f", wall: "#e6dcc8", door: "#6b3f28" }, 119);
    s.box(83, 119, 61, 2, PAVING, true);
    s.build("shop", 118, 116, { roof: "#a59a88", door: "#2f6f9f" }, 119);
    homes(s, 83, 142, low);
    homes(s, 237, 318, low);
    homes(s, 237, 318, 119);
    s.box(237, 119, 83, 2, PAVING, true);

    // Bottom.
    homes(s, 83, 142, 178);
    s.box(83, 178, 61, 2, PAVING, true);
    homes(s, 157, 222, 178);
    s.box(157, 178, 67, 2, PAVING, true);
    farm(s);
    forest(s, 5, 0.57);
    paddock(s);
    return s.cells;
}
