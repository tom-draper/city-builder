import type { Layout } from "../world/layout";
import { hash, noise } from "../world/random";
import { isBuilding, OFF_MAP, T } from "../world/tiles";
import type { World } from "../world/world";
import { buildingPixel, HEIGHT } from "./buildings";
import { hex, mix, seasonal, shade, YEAR_STEPS } from "./colour";

const GRASS = seasonal(["#8bd163", "#74bd55", "#b3b058", "#9db383"], [1, 0.95, 1.05, 0.9]);
const FLOOR = seasonal(["#5f9a48", "#4f8742", "#8b7a3f", "#7d8767"], [1, 0.92]);
const SAND = ["#f2d7a6", "#ecce9b", "#f7dfb3", "#e4c48e"].map(hex);
const PAPER = hex("#fffdf5");
const PAPER_DOT = hex("#e6e0cf");
const WATER = ["#7fd6e0", "#56bfdf", "#3aa6da", "#2f93cf", "#2884c2"].map(hex);
const FOAM = hex("#e6fbf6");
const SNOW = [hex("#f6fbff"), hex("#e6eff8"), hex("#ffffff")];
const ROAD = hex("#525a60");
const KERB = hex("#8d9499");
const PAINT = hex("#e8e6da");
const PAVING = [hex("#d9cdb8"), hex("#cfc2ab"), hex("#e2d7c4")];
const RUNWAY = hex("#454b52");
const SOIL = [hex("#8a6546"), hex("#77563b")];
const WOOD = hex("#8b5e34");
const FLOWERS = ["#ffffff", "#ffd84d", "#f59ac0"].map(hex);

const PINE = seasonal(["#2c7a4b", "#256b42", "#2a6745", "#2f6350"], [1.3, 1, 0.74]);
const OAK = seasonal(["#58a944", "#3f8f3f", "#d98a2b", "#8d7a66"], [1.22, 1, 0.76]);
const MAPLE = seasonal(["#6bb04a", "#4a9a45", "#c94f2c", "#87705f"], [1.22, 1, 0.76]);
const BLOSSOM = seasonal(["#f2a7c3", "#5aa250", "#e0b040", "#92806f"], [1.16, 1, 0.8]);
const HEDGE = seasonal(["#3f8a45", "#2f7440", "#56793a", "#3d6a4c"], [1.25, 1, 0.74]);
const YOUNG = seasonal(["#9ccf5a", "#5fae48", "#c98f35", "#8a6546"], [1, 0.86]);
const RIPE = seasonal(["#7fb950", "#e3c552", "#a9783f", "#77563b"], [1, 0.86]);

/** Repeating noise tables, so painting a pixel needs no noise calls. */
const N = 256;
const WOBBLE_X = new Int8Array(N * N);
const WOBBLE_Y = new Int8Array(N * N);
const PATCH = new Float32Array(N * N);
const GRAIN = new Float32Array(N * N);
for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
        const i = y * N + x;
        WOBBLE_X[i] = Math.round((noise(x / 6, y / 6, 20) - 0.5) * 9);
        WOBBLE_Y[i] = Math.round((noise(x / 6, y / 6, 21) - 0.5) * 9);
        PATCH[i] = noise(x / 11, y / 11, 22);
        GRAIN[i] = hash(x, y, 23);
    }
}

type Tree = { x: number; y: number; r: number; pine: boolean; ramp: Uint32Array };

function natural(t: number): boolean {
    return t <= T.Forest;
}

function snowCover(year: number): number {
    if (year >= 2.85 && year < 3.2) return (year - 2.85) / 0.35;
    if (year >= 3.2 && year < 3.7) return 1;
    if (year >= 3.7) return (4 - year) / 0.3;
    return 0;
}

const CHUNK = 128;

/**
 * Paints the whole map, one image pixel per art pixel, into an offscreen canvas.
 * Every pixel is a pure function of nearby tiles and the season, so any tile can
 * be repainted on its own without seams.
 */
export class Painter {
    readonly canvas: HTMLCanvasElement;
    private readonly ctx: CanvasRenderingContext2D;
    private readonly image: ImageData;
    private readonly px: Uint32Array;
    private readonly pw: number;
    private readonly ph: number;
    private readonly seen: Uint32Array;
    private readonly paintedStep: Uint8Array;
    private readonly jitter: Float32Array;
    private readonly dirtyChunks = new Set<number>();
    private cursor = 0;
    private readonly trees: Tree[] = [];

    constructor(private world: World, private layout: Layout) {
        this.pw = world.w * 8;
        this.ph = world.h * 8;
        this.canvas = document.createElement("canvas");
        this.canvas.width = this.pw;
        this.canvas.height = this.ph;
        this.ctx = this.canvas.getContext("2d")!;
        this.image = this.ctx.createImageData(this.pw, this.ph);
        this.px = new Uint32Array(this.image.data.buffer);
        const n = world.w * world.h;
        this.seen = new Uint32Array(n);
        this.paintedStep = new Uint8Array(n);
        this.jitter = new Float32Array(n);
        // Each tile turns with the season at its own moment.
        for (let i = 0; i < n; i++) this.jitter[i] = (hash(i % world.w, (i / world.w) | 0, 30) - 0.5) * 0.3;
    }

    paintAll(year: number): void {
        for (let i = 0; i < this.seen.length; i++) this.paintTile(i, year);
        this.seen.set(this.layout.signature);
        this.flush();
    }

    /** Repaints tiles whose appearance changed since the last call, and their surroundings. */
    sync(year: number): void {
        const { w, h } = this.world;
        const { signature } = this.layout;
        const stale = new Set<number>();
        for (let i = 0; i < signature.length; i++) {
            if (signature[i] === this.seen[i]) continue;
            this.seen[i] = signature[i];
            const x = i % w;
            const y = (i / w) | 0;
            for (let ty = Math.max(0, y - 1); ty <= Math.min(h - 1, y + 1); ty++) {
                for (let tx = Math.max(0, x - 1); tx <= Math.min(w - 1, x + 1); tx++) stale.add(ty * w + tx);
            }
        }
        for (const i of stale) this.paintTile(i, year);
        this.flush();
    }

    /** Repaints up to `budget` tiles that have fallen behind the season. */
    followSeason(year: number, budget: number): void {
        const n = this.paintedStep.length;
        for (let k = 0; k < n && budget > 0; k++) {
            const i = this.cursor;
            this.cursor = (this.cursor + 1) % n;
            if (this.paintedStep[i] === this.stepFor(i, year)) continue;
            this.paintTile(i, year);
            budget--;
        }
        this.flush();
    }

    private stepFor(i: number, year: number): number {
        return Math.floor((((year + this.jitter[i] + 4) % 4) / 4) * YEAR_STEPS) % YEAR_STEPS;
    }

    private flush(): void {
        const across = Math.ceil(this.pw / CHUNK);
        for (const c of this.dirtyChunks) {
            this.ctx.putImageData(this.image, 0, 0, (c % across) * CHUNK, Math.floor(c / across) * CHUNK, CHUNK, CHUNK);
        }
        this.dirtyChunks.clear();
    }

    private treeAt(tx: number, ty: number): Tree | null {
        if (this.world.at(tx, ty) !== T.Forest) return null;
        const kind = hash(tx, ty, 40);
        if (kind > 0.94) return null;
        const pine = kind < 0.42 || (noise(tx / 9, ty / 9, 45) > 0.58 && kind < 0.8);
        return {
            x: tx * 8 + 4 + Math.round((hash(tx, ty, 41) - 0.5) * 4),
            y: ty * 8 + 4 + Math.round((hash(tx, ty, 42) - 0.5) * 4),
            r: (pine ? 3.7 : 4.3) + hash(tx, ty, 43) * 1.4,
            pine,
            ramp: pine ? PINE : kind < 0.66 ? OAK : kind < 0.86 ? MAPLE : BLOSSOM,
        };
    }

    /** Topmost tree covering a pixel, with trees lower on screen in front. */
    private canopy(px: number, py: number): Tree | null {
        let best: Tree | null = null;
        for (const t of this.trees) {
            const dx = px - t.x;
            const dy = py - t.y;
            const d = dx * dx + dy * dy;
            const ragged = GRAIN[(py & 255) * N + (px & 255)] < 0.3 ? 0.8 : 1;
            if (d <= t.r * t.r * ragged && (!best || t.y > best.y)) best = t;
        }
        return best;
    }

    private paintTile(i: number, year: number): void {
        const { world, layout, trees } = this;
        const { w } = world;
        const tx = i % w;
        const ty = (i / w) | 0;
        const type = world.tiles[i];
        const step = this.stepFor(i, year);
        this.paintedStep[i] = step;
        const snow = snowCover((step / YEAR_STEPS) * 4);
        this.dirtyChunks.add((ty >> 4) * Math.ceil(this.pw / CHUNK) + (tx >> 4));

        trees.length = 0;
        let mixed = false;
        let tall = false;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const t = world.at(tx + dx, ty + dy);
                if (t !== type && t !== OFF_MAP) mixed = true;
                if (dx <= 0 && dy <= 0 && isBuilding(t)) tall = true;
                const tree = this.treeAt(tx + dx, ty + dy);
                if (tree) trees.push(tree);
            }
        }
        const b = layout.building(tx, ty);

        for (let ly = 0; ly < 8; ly++) {
            for (let lx = 0; lx < 8; lx++) {
                const x = tx * 8 + lx;
                const y = ty * 8 + ly;
                const n = (y & 255) * N + (x & 255);
                const snowy = snow > 0 && PATCH[n] * 0.7 + GRAIN[n] * 0.3 < snow * 1.02;
                let c = 0;
                if (b) {
                    const v = buildingPixel(b, x - b.x * 8, y - b.y * 8);
                    if (v < 0) c = snowy ? mix(-v, SNOW[0], 0.82) : -v;
                    else c = v;
                    if (c === 0) c = this.plot(b.type, x, y, n, step, snowy);
                    this.px[y * this.pw + x] = c;
                    continue;
                }
                if (natural(type)) {
                    c = this.naturalPixel(type, x, y, n, step, snowy, mixed);
                    if (trees.length > 0) {
                        const tree = this.canopy(x, y);
                        if (tree) {
                            this.px[y * this.pw + x] = this.leaf(tree, x, y, n, step, snow);
                            continue;
                        }
                        if (this.canopy(x - 2, y - 1)) c = shade(c, 0.74);
                    }
                } else {
                    c = this.builtPixel(type, i, tx, ty, lx, ly, x, y, n, step, snowy);
                }
                if (tall && this.inShadow(x, y)) c = shade(c, 0.7);
                this.px[y * this.pw + x] = c;
            }
        }
    }

    /** Shadows fall down and to the right, away from the light. */
    private inShadow(x: number, y: number): boolean {
        for (let k = 1; k <= 8; k++) {
            const t = this.world.at((x - k) >> 3, (y - (k >> 1)) >> 3);
            if ((HEIGHT[t] ?? 0) >= k) return true;
        }
        return false;
    }

    private leaf(t: Tree, x: number, y: number, n: number, step: number, snow: number): number {
        const dx = x - t.x;
        const dy = y - t.y;
        const lit = (dx + dy * 1.3) / t.r + (GRAIN[n] - 0.5) * 0.7;
        const tone = lit < -0.45 ? 0 : lit > 0.5 ? 2 : 1;
        if (snow > 0) {
            const cover = t.pine ? 0.15 : -0.35;
            if (lit < cover * snow - (1 - snow) * 1.5) return SNOW[tone === 0 ? 2 : 0];
        }
        if (t.pine && dx === 0 && dy === -1) return t.ramp[step * 3];
        return t.ramp[step * 3 + tone];
    }

    private grass(n: number, step: number, snowy: boolean): number {
        if (snowy) return SNOW[GRAIN[n] < 0.12 ? 1 : 0];
        const g = GRAIN[n];
        const bloom = step < YEAR_STEPS * 0.42 && step > 3;
        if (bloom && g > 0.993 && PATCH[n] > 0.5) return FLOWERS[Math.floor(g * 100000) % 3];
        const tone = g < 0.1 ? 3 : g < 0.2 ? 2 : PATCH[n] > 0.52 ? 1 : 0;
        return GRASS[step * 4 + tone];
    }

    /** Type of the natural ground at a pixel, wobbled so borders look organic. */
    private wobbled(type: number, x: number, y: number): number {
        const n = (y & 255) * N + (x & 255);
        const t = this.world.at((x + WOBBLE_X[n]) >> 3, (y + WOBBLE_Y[n]) >> 3);
        return t !== OFF_MAP && natural(t) ? t : type;
    }

    private naturalPixel(type: number, x: number, y: number, n: number, step: number, snowy: boolean, mixed: boolean): number {
        const t = mixed ? this.wobbled(type, x, y) : type;
        if (t === T.Water) {
            if (mixed) {
                const shore =
                    this.wobbled(type, x - 1, y) !== T.Water ||
                    this.wobbled(type, x + 1, y) !== T.Water ||
                    this.wobbled(type, x, y - 1) !== T.Water ||
                    this.wobbled(type, x, y + 1) !== T.Water;
                if (shore) return FOAM;
            }
            const sx = (x + WOBBLE_X[n]) >> 3;
            const sy = (y + WOBBLE_Y[n]) >> 3;
            const depth = this.world.inside(sx, sy) ? this.layout.depth[sy * this.world.w + sx] || 1 : 5;
            return WATER[depth - 1];
        }
        if (t === T.Sand) {
            if (snowy && PATCH[n] < 0.55) return SNOW[1];
            const g = GRAIN[n];
            return SAND[g < 0.08 ? 3 : g < 0.2 ? 2 : PATCH[n] > 0.5 ? 1 : 0];
        }
        if (t === T.Empty) return (x & 7) === 0 && (y & 7) === 0 ? PAPER_DOT : PAPER;
        if (t === T.Forest) return snowy ? SNOW[1] : FLOOR[step * 2 + (GRAIN[n] < 0.35 ? 1 : 0)];
        return this.grass(n, step, snowy);
    }

    /** The strip of ground around the edge of a building. */
    private plot(type: number, x: number, y: number, n: number, step: number, snowy: boolean): number {
        if (type === T.Flats || type === T.Shop) return this.paving(x, y, n, snowy);
        if (type === T.Fishing) return x % 3 === 0 ? shade(WOOD, 0.75) : shade(WOOD, 1.15);
        return this.grass(n, step, snowy);
    }

    private paving(x: number, y: number, n: number, snowy: boolean): number {
        if (snowy && PATCH[n] < 0.32) return SNOW[1];
        const row = y >> 2;
        if (y % 4 === 3 || (x + (row % 2) * 2) % 4 === 3) return PAVING[1];
        return hash((x + (row % 2) * 2) >> 2, row, 50) < 0.25 ? PAVING[2] : PAVING[0];
    }

    private builtPixel(
        type: number, i: number, tx: number, ty: number, lx: number, ly: number,
        x: number, y: number, n: number, step: number, snowy: boolean,
    ): number {
        const { world } = this;
        switch (type) {
            case T.Road:
                return this.road(i, tx, ty, lx, ly, n, snowy);
            case T.Runway:
                return this.runway(i, lx, ly, n);
            case T.Path:
                return this.paving(x, y, n, snowy);
            case T.Crops: {
                const field = Math.floor(noise(tx / 7, ty / 7, 60) * 3);
                const row = field === 1 ? lx % 4 : ly % 4;
                if (row === 3) return snowy ? SNOW[1] : SOIL[1];
                if (snowy) return row === 1 ? shade(SNOW[1], 0.93) : SNOW[0];
                const ramp = field === 2 ? YOUNG : RIPE;
                const season = (step / YEAR_STEPS) * 4;
                // Bare soil shows through in early spring, and after the harvest.
                const cover = season < 0.8 ? 0.35 + season * 0.8 : season > 2.3 ? 0.25 : 1;
                return GRAIN[n] > cover ? SOIL[0] : ramp[step * 2 + (row === 2 ? 1 : 0)];
            }
            case T.Hedge: {
                const open = (dx: number, dy: number) => world.at(tx + dx, ty + dy) !== T.Hedge;
                const top = ly < 2 && open(0, -1);
                const bottom = ly > 5 && open(0, 1);
                const left = lx < 1 && open(-1, 0);
                const right = lx > 6 && open(1, 0);
                if (left || right || ly === 7 && bottom || ly === 0 && top) return this.grass(n, step, snowy);
                if (snowy && (top || GRAIN[n] < 0.4)) return SNOW[0];
                const tone = top ? 0 : bottom ? 2 : GRAIN[n] < 0.25 ? 0 : GRAIN[n] > 0.75 ? 2 : 1;
                return HEDGE[step * 3 + tone];
            }
            default: {
                // Fence: a post in the middle, rails towards neighbouring fences.
                const post = lx >= 3 && lx <= 4 && ly >= 1 && ly <= 6;
                const east = world.at(tx + 1, ty) === T.Fence && lx > 4;
                const west = world.at(tx - 1, ty) === T.Fence && lx < 3;
                const north = world.at(tx, ty - 1) === T.Fence && ly < 1 && lx >= 3 && lx <= 4;
                const south = world.at(tx, ty + 1) === T.Fence && ly > 6 && lx >= 3 && lx <= 4;
                if (post) return ly === 1 ? (snowy ? SNOW[0] : shade(WOOD, 1.4)) : lx === 3 ? shade(WOOD, 1.1) : shade(WOOD, 0.85);
                if ((east || west) && (ly === 2 || ly === 5)) return shade(WOOD, 1.2);
                if (north || south) return shade(WOOD, 0.95);
                const under = (east || west) && (ly === 3 || ly === 6);
                const ground = this.grass(n, step, snowy);
                return under ? shade(ground, 0.8) : ground;
            }
        }
    }

    private road(i: number, tx: number, ty: number, lx: number, ly: number, n: number, snowy: boolean): number {
        const { world, layout } = this;
        const edge = (dx: number, dy: number, on: boolean) => {
            if (!on) return 0;
            const t = world.at(tx + dx, ty + dy);
            if (t === T.Road || t === T.Runway || t === OFF_MAP) return 0;
            return t === T.Water ? 2 : 1;
        };
        const kerb = Math.max(edge(0, -1, ly === 0), edge(0, 1, ly === 7), edge(-1, 0, lx === 0), edge(1, 0, lx === 7));
        if (kerb === 2) return (lx + ly) % 4 === 0 ? hex("#b9b2a2") : hex("#ddd6c5");
        if (kerb === 1) return snowy ? SNOW[1] : KERB;

        const crossing = layout.crossing[i];
        if (crossing === 1 && lx % 4 < 2) return PAINT;
        if (crossing === 2 && ly % 4 < 2) return PAINT;
        const h = layout.runH[i];
        const v = layout.runV[i];
        if (!crossing) {
            // Dashes run down the middle of roads up to five tiles wide.
            if (h > v && v >= 2 && v <= 5 && layout.offV[i] * 8 + ly === v * 4 && lx < 4) return PAINT;
            if (v > h && h >= 2 && h <= 5 && layout.offH[i] * 8 + lx === h * 4 && ly < 4) return PAINT;
        }
        const g = GRAIN[n];
        return g < 0.08 ? shade(ROAD, 0.93) : g > 0.94 ? shade(ROAD, 1.08) : ROAD;
    }

    private runway(i: number, lx: number, ly: number, n: number): number {
        const { layout } = this;
        const horizontal = layout.runH[i] >= layout.runV[i];
        const length = (horizontal ? layout.runH[i] : layout.runV[i]) * 8;
        const width = (horizontal ? layout.runV[i] : layout.runH[i]) * 8;
        const along = (horizontal ? layout.offH[i] : layout.offV[i]) * 8 + (horizontal ? lx : ly);
        const across = (horizontal ? layout.offV[i] : layout.offH[i]) * 8 + (horizontal ? ly : lx);
        const fromEnd = Math.min(along, length - 1 - along);
        if (across === 0 || across === width - 1) return shade(RUNWAY, 1.3);
        if (across === 2 || across === width - 3) return PAINT;
        if (fromEnd >= 4 && fromEnd < 14 && across > 4 && across < width - 5 && across % 4 < 2) return PAINT;
        if (fromEnd > 20 && (across === width / 2 || across === width / 2 - 1) && along % 16 < 9) return PAINT;
        return GRAIN[n] < 0.1 ? shade(RUNWAY, 0.94) : RUNWAY;
    }
}
