import { hash } from "./random";
import { isBuilding, OFF_MAP, T } from "./tiles";
import type { World } from "./world";

export type Building = { x: number; y: number; w: number; h: number; type: number; seed: number };
export type Strip = { x: number; y: number; length: number; width: number; horizontal: boolean };
export type Lamp = { x: number; y: number };

const MAX_RUN = 250;
export const MIN_RUNWAY = 14;

const MAX_SIZE: Record<number, [number, number]> = {
    [T.House]: [3, 2],
    [T.Flats]: [3, 4],
    [T.Shop]: [6, 4],
    [T.Farm]: [4, 3],
    [T.Fishing]: [3, 2],
};

/** Offset squeezed into 3 bits: exact near the start of a run, then repeating like the dashes do. */
function phase(offset: number): number {
    return offset < 4 ? offset : 4 + (offset & 3);
}

/** How much traffic each kind of building draws. */
const TRIPS: Record<number, number> = { [T.Shop]: 4, [T.Flats]: 3, [T.House]: 2, [T.Farm]: 1 };

/**
 * Everything derived from the raw tiles: which tiles join into one building, how
 * wide roads are, where crossings, lamps and runways sit, and how deep water is.
 */
export class Layout {
    readonly buildingAt: Int32Array;
    buildings: Building[] = [];
    /** Distance in tiles from water to the nearest shore, capped at 5. */
    readonly depth: Uint8Array;
    /** Width of the road or runway a tile belongs to, and the tile's offset in it, on each axis. */
    readonly runH: Uint8Array;
    readonly runV: Uint8Array;
    readonly offH: Uint8Array;
    readonly offV: Uint8Array;
    /** 1 when walkers cross vertically, 2 when horizontally. */
    readonly crossing: Uint8Array;
    lamps: Lamp[] = [];
    strips: Strip[] = [];
    /** Road tiles where trips start and end, repeated to weight busier places. */
    carStops: number[] = [];
    doors: number[] = [];
    population = 0;
    /** Fingerprint of how each tile looks, used to find what needs repainting. */
    readonly signature: Uint32Array;

    constructor(private world: World) {
        const n = world.w * world.h;
        this.buildingAt = new Int32Array(n);
        this.depth = new Uint8Array(n);
        this.runH = new Uint8Array(n);
        this.runV = new Uint8Array(n);
        this.offH = new Uint8Array(n);
        this.offV = new Uint8Array(n);
        this.crossing = new Uint8Array(n);
        this.signature = new Uint32Array(n);
        this.update();
    }

    update(): void {
        this.findBuildings();
        this.measureWater();
        this.measureRuns();
        this.findCrossings();
        this.findLamps();
        this.findStrips();
        this.findStops();
        this.sign();
    }

    building(x: number, y: number): Building | null {
        if (!this.world.inside(x, y)) return null;
        const id = this.buildingAt[y * this.world.w + x];
        return id < 0 ? null : this.buildings[id];
    }

    private findBuildings(): void {
        const { w, h, tiles } = this.world;
        this.buildingAt.fill(-1);
        this.buildings = [];
        this.population = 0;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                const type = tiles[i];
                if (!isBuilding(type) || this.buildingAt[i] >= 0) continue;
                const free = (tx: number, ty: number) =>
                    tx < w && ty < h && tiles[ty * w + tx] === type && this.buildingAt[ty * w + tx] < 0;
                let [maxW, maxH] = MAX_SIZE[type];
                if (type === T.House && hash(x, y, 90) < 0.55) maxW = 2;
                let bw = 1;
                while (bw < maxW && free(x + bw, y)) bw++;
                let bh = 1;
                grow: while (bh < maxH) {
                    for (let k = 0; k < bw; k++) if (!free(x + k, y + bh)) break grow;
                    bh++;
                }
                const id = this.buildings.length;
                for (let ty = y; ty < y + bh; ty++) this.buildingAt.fill(id, ty * w + x, ty * w + x + bw);
                this.buildings.push({ x, y, w: bw, h: bh, type, seed: hash(x, y, 91) });
                if (type === T.House) this.population += 1 + bw * bh * 0.5;
                if (type === T.Flats) this.population += bw * bh * 6;
            }
        }
        this.population = Math.round(this.population);
    }

    private measureWater(): void {
        const { w, h, tiles } = this.world;
        const n = w * h;
        const d = this.depth;
        for (let i = 0; i < n; i++) d[i] = tiles[i] === T.Water ? 5 : 0;
        for (let pass = 1; pass < 5; pass++) {
            for (let i = 0; i < n; i++) {
                if (d[i] !== 5) continue;
                const x = i % w;
                const y = (i / w) | 0;
                const near = pass - 1;
                if (
                    (x > 0 && d[i - 1] === near) ||
                    (x < w - 1 && d[i + 1] === near) ||
                    (y > 0 && d[i - w] === near) ||
                    (y < h - 1 && d[i + w] === near)
                ) {
                    d[i] = pass;
                }
            }
        }
    }

    private measureRuns(): void {
        const { w, h, tiles } = this.world;
        const scan = (outer: number, inner: number, stepO: number, stepI: number, run: Uint8Array, off: Uint8Array) => {
            for (let o = 0; o < outer; o++) {
                for (let i = 0; i < inner; ) {
                    const base = o * stepO + i * stepI;
                    const type = tiles[base];
                    let n = 1;
                    if (type === T.Road || type === T.Runway) {
                        while (i + n < inner && tiles[base + n * stepI] === type) n++;
                        for (let k = 0; k < n; k++) {
                            run[base + k * stepI] = Math.min(n, MAX_RUN);
                            off[base + k * stepI] = k;
                        }
                    } else {
                        run[base] = 0;
                        off[base] = 0;
                    }
                    i += n;
                }
            }
        };
        scan(h, w, w, 1, this.runH, this.offH);
        scan(w, h, 1, w, this.runV, this.offV);
    }

    /**
     * Roads get a crossing where paths meet them on both sides. Where the paths run
     * alongside instead, only the ends of the block are striped.
     */
    private findCrossings(): void {
        const { w, h, tiles } = this.world;
        const { crossing, runH, runV, offH, offV } = this;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                crossing[i] = 0;
                if (tiles[i] !== T.Road) continue;
                const top = y - offV[i];
                const left = x - offH[i];
                const path = (tx: number, ty: number) => this.world.at(tx, ty) === T.Path;
                if (runV[i] <= 4 && path(x, top - 1) && path(x, top + runV[i])) crossing[i] = 1;
                else if (runH[i] <= 4 && path(left - 1, y) && path(left + runH[i], y)) crossing[i] = 2;
            }
        }
        const thin = (kind: number, lines: number, length: number, line: number, step: number) => {
            for (let l = 0; l < lines; l++) {
                for (let from = 0; from < length; from++) {
                    let to = from;
                    while (to < length && crossing[l * line + to * step] === kind) to++;
                    const long = to - from;
                    if (long > 3) {
                        const [a, b] = long >= 10 ? [from + 2, to - 2] : [from + 2, to];
                        for (let k = a; k < b; k++) crossing[l * line + k * step] = 0;
                    }
                    from = to;
                }
            }
        };
        thin(1, h, w, w, 1);
        thin(2, w, h, 1, w);
    }

    private findLamps(): void {
        const { w, h, tiles } = this.world;
        this.lamps = [];
        const dark = (x: number, y: number) => {
            const t = this.world.at(x, y);
            return t !== T.Road && t !== T.Water && t !== OFF_MAP;
        };
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (tiles[i] !== T.Road) continue;
                if (this.runH[i] > 6 && this.runV[i] < 6) {
                    if (x % 8 === 0 && dark(x, y - 1)) this.lamps.push({ x: x * 8 + 4, y: y * 8 });
                    if (x % 8 === 4 && dark(x, y + 1)) this.lamps.push({ x: x * 8 + 4, y: y * 8 + 7 });
                } else if (this.runV[i] > 6 && this.runH[i] < 6) {
                    if (y % 8 === 0 && dark(x - 1, y)) this.lamps.push({ x: x * 8, y: y * 8 + 4 });
                    if (y % 8 === 4 && dark(x + 1, y)) this.lamps.push({ x: x * 8 + 7, y: y * 8 + 4 });
                }
            }
        }
    }

    private findStrips(): void {
        const { w, h, tiles } = this.world;
        this.strips = [];
        const seen = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
            if (tiles[i] !== T.Runway || seen[i]) continue;
            const x = i % w;
            const y = (i / w) | 0;
            const width = this.runH[i];
            const height = this.runV[i];
            for (let ty = y; ty < y + height; ty++) seen.fill(1, ty * w + x, ty * w + x + width);
            const horizontal = width >= height;
            const length = horizontal ? width : height;
            const across = horizontal ? height : width;
            if (length < MIN_RUNWAY || across < 2) continue;
            this.strips.push({ x, y, length, width: across, horizontal });
        }
    }

    private findStops(): void {
        const { w, h, tiles } = this.world;
        this.carStops = [];
        this.doors = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                const t = tiles[i];
                if (t === T.Road) {
                    let weight = 0;
                    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) weight = 6;
                    else weight = this.kerbside(x, y);
                    for (let k = 0; k < weight; k++) this.carStops.push(i);
                } else if (t === T.Path || t === T.Grass || t === T.Sand) {
                    let weight = 0;
                    if (this.world.neighbourIs(x, y, T.Shop)) weight = 3;
                    else if (this.world.neighbourIs(x, y, T.Flats)) weight = 3;
                    else if (this.world.neighbourIs(x, y, T.House)) weight = 1;
                    if (t === T.Path) weight *= 3;
                    for (let k = 0; k < weight; k++) this.doors.push(i);
                }
            }
        }
    }

    /** How many trips the nearest building across the pavement brings to a road tile. */
    private kerbside(x: number, y: number): number {
        let most = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            for (let d = 1; d <= 4; d++) {
                const t = this.world.at(x + dx * d, y + dy * d);
                if (t === T.Road) break;
                const weight = TRIPS[t];
                if (weight) most = Math.max(most, weight);
            }
        }
        return most;
    }

    private sign(): void {
        const { w, h, tiles } = this.world;
        for (let i = 0; i < w * h; i++) {
            let s = tiles[i] | (this.depth[i] << 4) | (this.crossing[i] << 7);
            const id = this.buildingAt[i];
            if (id >= 0) {
                const b = this.buildings[id];
                s |= ((i % w) - b.x) << 9;
                s |= (((i / w) | 0) - b.y) << 12;
                s |= b.w << 15;
                s |= b.h << 18;
            } else {
                // Markings only depend on the road's narrow width and which way it runs.
                s |= Math.min(this.runH[i], 15) << 9;
                s |= Math.min(this.runV[i], 15) << 13;
                s |= phase(this.offH[i]) << 17;
                s |= phase(this.offV[i]) << 20;
                s |= Math.min(this.runH[i] - this.offH[i], 3) << 23;
                s |= Math.min(this.runV[i] - this.offV[i], 3) << 25;
                s |= (this.runH[i] > this.runV[i] ? 1 : 0) << 27;
            }
            this.signature[i] = s >>> 0;
        }
    }
}
