import { isBuilding, M } from "./materials";
import type { World } from "./world";

export type Building = { cells: number; doors: number[]; people: number };
export type Strip = { x: number; y: number; length: number; width: number; horizontal: boolean };
export type Spot = { x: number; y: number };
/** A lamp or window: its centre and the cells it was drawn with. */
export type Glow = Spot & { cells: number[] };

export const MIN_RUNWAY = 30;
/** How far a building can be from a road and still have cars. */
const DRIVEWAY = 14;
const GRAZING = 16;

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

export function isRoad(material: number): boolean {
    return material === M.Road || material === M.Crossing;
}

/** Everything the simulation needs to know about the drawing. It only ever reads the pixels. */
export class Layout {
    buildings: Building[] = [];
    /** Road cells in a straight line from each cell, for right, down, left, up. */
    readonly runs: Uint8Array[];
    /** Steps to the nearest shore for water, capped at 9. */
    readonly depth: Uint8Array;
    /** Grass within reach of a barn, without crossing a fence. */
    readonly pasture: Uint8Array;
    windows: Glow[] = [];
    lamps: Glow[] = [];
    chimneys: Spot[] = [];
    strips: Strip[] = [];
    /** Where cars start and finish. Busier places appear more than once. */
    carStops: number[] = [];
    /** Where people start and finish. Busier places appear more than once. */
    doors: number[] = [];
    /** Water beside a jetty. */
    moorings: number[] = [];

    constructor(private world: World) {
        const n = world.w * world.h;
        this.runs = DX.map(() => new Uint8Array(n));
        this.depth = new Uint8Array(n);
        this.pasture = new Uint8Array(n);
        this.update();
    }

    update(): void {
        this.measureRoads();
        this.measureWater();
        this.findBuildings();
        this.findStops();
        this.findPasture();
        this.lamps = this.glows(M.Lamp);
        this.windows = this.glows(M.Window);
        this.chimneys = this.groups((t) => t === M.Chimney).map((g) => ({ x: (g[0] % this.world.w) + 0.5, y: (g[0] / this.world.w) | 0 }));
        this.strips = this.groups((t) => t === M.Runway).flatMap((g) => this.strip(g) ?? []);
        const { w, tiles } = this.world;
        this.moorings = [];
        for (let i = 0; i < tiles.length; i++) {
            if (tiles[i] === M.Water && this.world.neighbourIs(i % w, (i / w) | 0, M.Jetty)) this.moorings.push(i);
        }
    }

    get population(): number {
        return this.buildings.reduce((sum, b) => sum + b.people, 0);
    }

    isCrossing(i: number): boolean {
        return this.world.tiles[i] === M.Crossing;
    }

    private glows(material: number): Glow[] {
        const { w } = this.world;
        return this.groups((t) => t === material).map((cells) => ({
            x: cells.reduce((sum, i) => sum + (i % w), 0) / cells.length + 0.5,
            y: cells.reduce((sum, i) => sum + ((i / w) | 0), 0) / cells.length + 0.5,
            cells,
        }));
    }

    /** Connected groups of cells whose material matches, in reading order. */
    private groups(match: (material: number) => boolean): number[][] {
        const { w, h, tiles } = this.world;
        const seen = new Uint8Array(w * h);
        const out: number[][] = [];
        for (let first = 0; first < tiles.length; first++) {
            if (seen[first] || !match(tiles[first])) continue;
            const group = [first];
            seen[first] = 1;
            for (let k = 0; k < group.length; k++) {
                this.around(group[k], (j) => {
                    if (seen[j] || !match(tiles[j])) return;
                    seen[j] = 1;
                    group.push(j);
                });
            }
            out.push(group);
        }
        return out;
    }

    private around(i: number, visit: (j: number) => void): void {
        const { w, h } = this.world;
        const x = i % w;
        if (x < w - 1) visit(i + 1);
        if (i < w * (h - 1)) visit(i + w);
        if (x > 0) visit(i - 1);
        if (i >= w) visit(i - w);
    }

    private measureRoads(): void {
        const { w, h, tiles } = this.world;
        for (let d = 0; d < 4; d++) {
            const run = this.runs[d];
            const step = DX[d] + DY[d] * w;
            const backwards = d < 2;
            for (let k = 0; k < tiles.length; k++) {
                const i = backwards ? tiles.length - 1 - k : k;
                const x = (i % w) + DX[d];
                const y = ((i / w) | 0) + DY[d];
                const open = x >= 0 && y >= 0 && x < w && y < h && isRoad(tiles[i + step]);
                run[i] = open ? Math.min(250, run[i + step] + 1) : 0;
            }
        }
    }

    private measureWater(): void {
        const { w, h, tiles } = this.world;
        this.depth.fill(0);
        let edge: number[] = [];
        for (let i = 0; i < tiles.length; i++) {
            if (tiles[i] !== M.Water) continue;
            const x = i % w;
            const y = (i / w) | 0;
            let shore = false;
            for (let d = 0; d < 4; d++) {
                const nx = x + DX[d];
                const ny = y + DY[d];
                if (nx >= 0 && ny >= 0 && nx < w && ny < h && tiles[ny * w + nx] !== M.Water) shore = true;
            }
            if (shore) {
                this.depth[i] = 1;
                edge.push(i);
            } else this.depth[i] = 9;
        }
        for (let level = 2; level < 9; level++) {
            const next: number[] = [];
            for (const i of edge) {
                this.around(i, (j) => {
                    if (this.depth[j] !== 9) return;
                    this.depth[j] = level;
                    next.push(j);
                });
            }
            edge = next;
        }
    }

    private findBuildings(): void {
        const { tiles } = this.world;
        this.buildings = this.groups(isBuilding).map((g) => {
            const glass = new Set(g.filter((i) => tiles[i] === M.Window));
            const rooms = [...glass].filter((i) => !glass.has(i - 1) && !glass.has(i - this.world.w)).length;
            const doors = g.filter((i) => tiles[i] === M.Door);
            return { cells: g.length, doors: doors.length > 0 ? doors : [this.outside(g)], people: Math.ceil(g.length / 40) + rooms * 2 };
        });
    }

    /** Somewhere to step outside, for a building drawn without a door. */
    private outside(group: number[]): number {
        const { tiles } = this.world;
        for (let k = group.length - 1; k >= 0; k--) {
            let out = -1;
            this.around(group[k], (j) => {
                if (tiles[j] <= M.Path && tiles[j] !== M.Water && !isRoad(tiles[j]) && tiles[j] !== M.Tree) out = j;
            });
            if (out >= 0) return out;
        }
        return group[group.length - 1];
    }

    private findStops(): void {
        const { w, h, tiles } = this.world;
        const nearest = new Int32Array(w * h).fill(-1);
        let edge: number[] = [];
        for (let i = 0; i < tiles.length; i++) {
            if (tiles[i] !== M.Road) continue;
            nearest[i] = i;
            edge.push(i);
        }
        for (let step = 0; step < DRIVEWAY; step++) {
            const next: number[] = [];
            for (const i of edge) {
                this.around(i, (j) => {
                    if (nearest[j] >= 0) return;
                    nearest[j] = nearest[i];
                    next.push(j);
                });
            }
            edge = next;
        }
        this.doors = [];
        this.carStops = [];
        for (const b of this.buildings) {
            const trips = Math.min(8, 1 + (b.people >> 2));
            for (let k = 0; k < trips; k++) {
                const door = b.doors[k % b.doors.length];
                this.doors.push(door);
                if (nearest[door] >= 0) this.carStops.push(nearest[door]);
            }
        }
        // Roads that run off the map bring in through traffic.
        const rim = (i: number) => {
            if (tiles[i] === M.Road) this.carStops.push(i);
        };
        for (let x = 0; x < w; x++) {
            rim(x);
            rim((h - 1) * w + x);
        }
        for (let y = 1; y < h - 1; y++) {
            rim(y * w);
            rim(y * w + w - 1);
        }
    }

    private findPasture(): void {
        const { tiles } = this.world;
        this.pasture.fill(0);
        let edge: number[] = [];
        for (let i = 0; i < tiles.length; i++) if (tiles[i] === M.Barn) edge.push(i);
        for (let step = 0; step < GRAZING; step++) {
            const next: number[] = [];
            for (const i of edge) {
                this.around(i, (j) => {
                    if (this.pasture[j] || tiles[j] !== M.Grass) return;
                    this.pasture[j] = 1;
                    next.push(j);
                });
            }
            edge = next;
        }
    }

    /** A runway is any mostly solid, straight block that is long enough to land on. */
    private strip(group: number[]): Strip | null {
        const { w } = this.world;
        let [x0, y0, x1, y1] = [Infinity, Infinity, 0, 0];
        for (const i of group) {
            const x = i % w;
            const y = (i / w) | 0;
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
        const wide = x1 - x0 + 1;
        const tall = y1 - y0 + 1;
        const horizontal = wide >= tall;
        const length = horizontal ? wide : tall;
        const width = horizontal ? tall : wide;
        if (length < MIN_RUNWAY || width * 3 > length || group.length < wide * tall * 0.7) return null;
        return { x: x0, y: y0, length, width, horizontal };
    }
}
