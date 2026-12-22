import { isRoad, type Layout } from "./layout";
import { isBuilding, M, MATERIALS } from "./materials";
import type { World } from "./world";

/** Land is judged in squares this many cells wide, so a scatter of single pixels still reads as one wood. */
export const PLOT = 8;

export type Wood = {
    plots: number[];
    trees: number;
    /** Trees well away from roads and buildings, and the grass there is beside them. */
    quiet: number;
    grazing: number;
    cells: number[];
};
export type Meadow = { plots: number[]; grass: number; flowers: number; cover: number };
/** How much of the bank is green, and how much of it has plants to hide in, from 0 to 1. */
export type Pond = { plots: number[]; cells: number[]; green: number; planted: number };

/** Trees in a square before it counts as woodland. */
const WOODED = 8;
/** Water bigger than this is a lake or the sea. */
const LAKE = 1200;

/** Where wild animals could live, judged from the drawing. */
export class Habitat {
    readonly w: number;
    readonly h: number;
    woods: Wood[] = [];
    meadows: Meadow[] = [];
    ponds: Pond[] = [];
    /** Open water, and how much of it washes up on sand. */
    sea: number[] = [];
    beach = 0;
    private readonly counts: Uint8Array[];
    private readonly loud: Uint8Array;
    private readonly near: number[][] = [];

    constructor(private world: World, private layout: Layout) {
        this.w = Math.ceil(world.w / PLOT);
        this.h = Math.ceil(world.h / PLOT);
        this.counts = Array.from({ length: MATERIALS }, () => new Uint8Array(this.w * this.h));
        this.loud = new Uint8Array(this.w * this.h);
        for (let p = 0; p < this.w * this.h; p++) this.near.push(this.touching(p));
    }

    /** The square a cell is in. */
    plot(x: number, y: number): number {
        return Math.floor(y / PLOT) * this.w + Math.floor(x / PLOT);
    }

    /** True if there is a road, runway or building in the square, or right next to it. */
    disturbed(plot: number): boolean {
        return this.loud[plot] > 0 || this.around(plot).some((p) => this.loud[p] > 0);
    }

    update(): void {
        const { tiles, w } = this.world;
        for (const c of this.counts) c.fill(0);
        this.loud.fill(0);
        for (let i = 0; i < tiles.length; i++) {
            const t = tiles[i];
            if (t === M.Empty) continue;
            const p = this.plot(i % w, (i / w) | 0);
            this.counts[t][p]++;
            if (isRoad(t) || t === M.Runway || isBuilding(t)) this.loud[p] = 1;
        }
        const count = (material: number, plots: Iterable<number>) => {
            let sum = 0;
            for (const p of plots) sum += this.counts[material][p];
            return sum;
        };
        const withEdges = (plots: number[]) => new Set([...plots, ...plots.flatMap((p) => this.around(p))]);

        this.woods = this.join((p) => this.counts[M.Tree][p] >= WOODED).map((plots) => {
            const calm = (ps: Iterable<number>) => [...ps].filter((p) => !this.disturbed(p));
            return { plots, trees: count(M.Tree, plots), quiet: count(M.Tree, calm(plots)), grazing: count(M.Grass, calm(withEdges(plots))), cells: [] };
        });
        const woodAt = new Map(this.woods.flatMap((wood) => wood.plots.map((p) => [p, wood] as const)));
        this.meadows = this.join((p) => !this.loud[p] && this.counts[M.Grass][p] >= 16 && this.counts[M.Flower][p] >= 2).map((plots) => ({
            plots, grass: count(M.Grass, plots), flowers: count(M.Flower, plots), cover: count(M.Tree, withEdges(plots)) + count(M.Hedge, withEdges(plots)),
        }));

        this.sea = [];
        this.beach = 0;
        const { waters, watersAt } = this.layout;
        const ponds = waters.map((): Pond & { bank: number } => ({ plots: [], cells: [], green: 0, planted: 0, bank: 0 }));
        for (let i = 0; i < tiles.length; i++) {
            if (tiles[i] === M.Tree) woodAt.get(this.plot(i % w, (i / w) | 0))?.cells.push(i);
            if (tiles[i] !== M.Water) continue;
            const open = waters[watersAt[i]].cells >= LAKE;
            const pond = ponds[watersAt[i]];
            if (open) this.sea.push(i);
            else pond.cells.push(i);
            const [x, y] = [i % w, (i / w) | 0];
            for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
                const bank = this.world.at(x + dx, y + dy);
                if (bank === M.Water || !this.world.inside(x + dx, y + dy)) continue;
                if (open) {
                    if (bank === M.Sand) this.beach++;
                    continue;
                }
                pond.bank++;
                const plant = [1, 2, 3].some((n) => [M.Tree, M.Flower, M.Hedge].includes(this.world.at(x + dx * n, y + dy * n) as never));
                if (plant) pond.planted++;
                if (plant || bank === M.Grass) pond.green++;
            }
        }
        this.ponds = ponds.filter((p) => p.cells.length > 0).map(({ cells, green, planted, bank }) => ({
            cells, plots: [...new Set(cells.map((i) => this.plot(i % w, (i / w) | 0)))], green: green / (bank || 1), planted: planted / (bank || 1),
        }));
    }

    /** The squares touching this one, corners included. */
    around(plot: number): number[] {
        return this.near[plot];
    }

    private touching(plot: number): number[] {
        const [x, y] = [plot % this.w, (plot / this.w) | 0];
        const out: number[] = [];
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if ((dx || dy) && x + dx >= 0 && y + dy >= 0 && x + dx < this.w && y + dy < this.h) out.push(plot + dy * this.w + dx);
            }
        }
        return out;
    }

    private join(match: (plot: number) => boolean): number[][] {
        const seen = new Set<number>();
        const out: number[][] = [];
        for (let first = 0; first < this.w * this.h; first++) {
            if (seen.has(first) || !match(first)) continue;
            const group = [first];
            seen.add(first);
            for (const p of group) {
                for (const q of this.around(p)) {
                    if (seen.has(q) || !match(q)) continue;
                    seen.add(q);
                    group.push(q);
                }
            }
            out.push(group);
        }
        return out;
    }
}
