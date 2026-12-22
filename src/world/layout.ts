import { isBuilding, M } from "./materials";
import type { World } from "./world";

/** What a building is for, judged from its shape, its windows and what stands near it. */
export type Kind = "home" | "flats" | "shop" | "office" | "factory" | "hall" | "barn" | "terminal";
export type Building = {
    kind: Kind;
    /** Its first cell, which stays the same while the building is added to. */
    key: number;
    cells: number;
    doors: number[];
    /** How many people live here, and how many work here. */
    people: number;
    jobs: number;
};
/** Somewhere off the runway to park. `reach` is how far the clear ground goes, and dx and dy point at the building. */
export type Stand = { cell: number; reach: number; dx: number; dy: number };
/** What a runway can take: light aircraft on a bare strip, small jets with a building, airliners at an airport. */
export type Service = "airstrip" | "airfield" | "airport";
export type Strip = {
    x: number;
    y: number;
    length: number;
    width: number;
    horizontal: boolean;
    service: Service;
    /** The building that serves it, or -1. */
    building: number;
    stands: Stand[];
};
/** A body of water. It is open if it runs off the map. */
export type Waters = { cells: number; depth: number; open: boolean };
export type Jetty = { cells: number[]; moorings: number[]; waters: number };
/** Ploughed land close enough to a barn to be worked. */
export type Field = { cells: number[] };
export type Spot = { x: number; y: number };
/** A lamp or window: its centre and the cells it was drawn with. */
export type Glow = Spot & { cells: number[] };

export const MIN_RUNWAY = 30;
/** Airliners need this much runway, and a building at least this big. */
export const AIRPORT_RUNWAY = 50;
export const AIRPORT_BUILDING = 120;
/** How far a building can be from a runway and still serve it. */
const AIRSIDE = 14;
/** How far a field can be from a barn. */
const FARMLAND = 70;
/** How far a building can be from a road and still have cars. */
const DRIVEWAY = 14;
/** How far a herd strays from its barn over open grass, and inside a fence. */
const GRAZING = 16;
const PADDOCK = 90;
/** Anything bigger than this is countryside rather than a pen. */
const PEN_CELLS = 5000;

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

export function isRoad(material: number): boolean {
    return material === M.Road || material === M.Crossing;
}

/** Everything the simulation needs to know about the drawing. It only ever reads the pixels. */
export class Layout {
    buildings: Building[] = [];
    /** Which building each cell belongs to, or -1. */
    readonly buildingAt: Int16Array;
    /** The road each cell would drive off from, or -1 if none is near. */
    readonly roadside: Int32Array;
    waters: Waters[] = [];
    /** Which body of water each cell belongs to, or -1. */
    readonly watersAt: Int16Array;
    jetties: Jetty[] = [];
    fields: Field[] = [];
    /** Road cells in a straight line from each cell, for right, down, left, up. */
    readonly runs: Uint8Array[];
    /** Steps to the nearest shore for water, capped at 9. */
    readonly depth: Uint8Array;
    /** Grass within reach of a barn, without crossing a fence. Counts the steps to the barn. */
    readonly pasture: Uint8Array;
    /** Which barn each pasture cell belongs to. */
    readonly herdAt: Int16Array;
    /** Barns whose pasture is fenced all the way round. */
    fenced = new Set<number>();
    windows: Glow[] = [];
    lamps: Glow[] = [];
    chimneys: Glow[] = [];
    strips: Strip[] = [];
    /** Where roads run off the map. */
    gateways: number[] = [];

    constructor(private world: World) {
        const n = world.w * world.h;
        this.runs = DX.map(() => new Uint8Array(n));
        this.depth = new Uint8Array(n);
        this.pasture = new Uint8Array(n);
        this.herdAt = new Int16Array(n);
        this.buildingAt = new Int16Array(n);
        this.roadside = new Int32Array(n);
        this.watersAt = new Int16Array(n);
        this.update();
    }

    update(): void {
        this.measureRoads();
        this.measureWater();
        this.findWaters();
        this.lamps = this.glows(M.Lamp);
        this.windows = this.glows(M.Window);
        this.findBuildings();
        this.findStrips();
        this.findRoadside();
        this.findPasture();
        this.findFields();
        this.chimneys = this.groups((t) => t === M.Chimney).map((g) => ({ x: (g[0] % this.world.w) + 0.5, y: (g[0] / this.world.w) | 0, cells: g }));
    }

    /** The building at a cell, if there is one. */
    building(cell: number): Building | undefined {
        return this.buildings[this.buildingAt[cell]];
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

    private findWaters(): void {
        const { w, h, tiles } = this.world;
        this.watersAt.fill(-1);
        this.waters = this.groups((t) => t === M.Water).map((g, k) => {
            const body = { cells: g.length, depth: 0, open: false };
            for (const i of g) {
                this.watersAt[i] = k;
                body.depth = Math.max(body.depth, this.depth[i]);
                if (i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1) body.open = true;
            }
            return body;
        });
        this.jetties = this.groups((t) => t === M.Jetty).flatMap((cells) => {
            const moorings = new Set<number>();
            for (const i of cells) this.around(i, (j) => tiles[j] === M.Water && moorings.add(j));
            // Boats keep to the biggest water the jetty reaches.
            const sizes = [...moorings].map((i) => this.watersAt[i]);
            const waters = sizes.reduce((best, k) => (best < 0 || this.waters[k].cells > this.waters[best].cells ? k : best), -1);
            return waters < 0 ? [] : [{ cells, waters, moorings: [...moorings].filter((i) => this.watersAt[i] === waters) }];
        });
    }

    private findBuildings(): void {
        this.buildingAt.fill(-1);
        const groups = this.groups(isBuilding);
        groups.forEach((g, k) => g.forEach((i) => (this.buildingAt[i] = k)));
        const windows: number[][][] = groups.map(() => []);
        for (const g of this.windows) windows[this.buildingAt[g.cells[0]]].push(g.cells);
        this.buildings = groups.map((g, k) => this.judge(g, windows[k]));
    }

    /** Works out what a building is, from its pixels alone. */
    private judge(g: number[], windows: number[][]): Building {
        const { w, tiles } = this.world;
        const count = (material: number) => g.reduce((n, i) => n + (tiles[i] === material ? 1 : 0), 0);
        const doors = g.filter((i) => tiles[i] === M.Door);
        const glass = windows.reduce((n, c) => n + c.length, 0);
        const span = (cells: number[]) => Math.max(...cells.map((i) => i % w)) - Math.min(...cells.map((i) => i % w)) + 1;
        const tops = [...new Set(windows.map((c) => (c[0] / w) | 0))].sort((a, b) => a - b);
        const floors = tops.filter((y, k) => k === 0 || y - tops[k - 1] > 1).length;
        const broad = windows.reduce((n, c) => n + (span(c) >= 4 ? c.length : 0), 0) * 2 >= glass && glass > 0;

        let kind: Kind = "home";
        if (count(M.Barn) * 3 >= g.length) kind = "barn";
        else if (floors >= 4) kind = broad ? "office" : "flats";
        else if (broad && g.length >= 40) kind = "shop";
        else if (doors.length > 0 && g.length >= 90 && glass < g.length * 0.1) kind = count(M.Chimney) > 0 ? "factory" : "hall";
        else if (g.length >= 280) kind = "flats";

        const rooms = windows.reduce((n, c) => {
            const pane = new Set(c);
            return n + c.filter((i) => !pane.has(i - 1) && !pane.has(i - w)).length;
        }, 0);
        // Nobody moves into a sketch. A home needs a door and enough size to be a building.
        const liveable = doors.length > 0 && g.length >= 12;
        const people = { home: Math.min(10, 1 + rooms * 2), flats: rooms * 2, shop: 1, barn: 2 };
        const jobs = { home: 0, flats: 0, shop: 4 + Math.ceil(g.length / 25), office: floors * 6, factory: Math.ceil(g.length / 10), hall: 5, barn: 2, terminal: 0 };
        return {
            kind,
            key: g[0],
            cells: g.length,
            doors: doors.length > 0 ? doors : [this.outside(g)],
            people: liveable ? (people[kind as keyof typeof people] ?? 0) : 0,
            jobs: jobs[kind],
        };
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

    /** Which road each place near one would use, and where roads leave the map. */
    private findRoadside(): void {
        const { w, h, tiles } = this.world;
        const nearest = this.roadside.fill(-1);
        let edge: number[] = [];
        this.gateways = [];
        for (let i = 0; i < tiles.length; i++) {
            if (tiles[i] !== M.Road) continue;
            nearest[i] = i;
            edge.push(i);
            const x = i % w;
            if (x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) this.gateways.push(i);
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
    }

    /** Grass round a barn. If any of it is properly fenced in, the herd keeps to that and has the run of all of it. */
    private findPasture(): void {
        const { tiles } = this.world;
        this.pasture.fill(0);
        this.herdAt.fill(-1);
        this.fenced.clear();
        const doorsteps: [number, number][] = [];
        for (let i = 0; i < tiles.length; i++) {
            if (tiles[i] === M.Barn) this.around(i, (j) => void (tiles[j] === M.Grass && doorsteps.push([j, this.buildingAt[i]])));
        }
        if (doorsteps.length === 0) return;

        const penned = this.findPens(doorsteps);
        const withPen = new Set(doorsteps.filter(([j]) => penned.has(j)).map(([, barn]) => barn));
        this.fenced = withPen;
        let edge: number[] = [];
        for (const [j, barn] of doorsteps) {
            if (this.pasture[j] || (withPen.has(barn) && !penned.has(j))) continue;
            this.pasture[j] = 1;
            this.herdAt[j] = barn;
            edge.push(j);
        }
        for (let step = 2; edge.length > 0 && step <= PADDOCK; step++) {
            const next: number[] = [];
            for (const i of edge) {
                if (step > GRAZING && !withPen.has(this.herdAt[i])) continue;
                this.around(i, (j) => {
                    if (this.pasture[j] || tiles[j] !== M.Grass) return;
                    this.pasture[j] = step;
                    this.herdAt[j] = this.herdAt[i];
                    next.push(j);
                });
            }
            edge = next;
        }
    }

    /** The cells inside a closed ring of fence or hedge, out of those that can be reached from beside a barn. */
    private findPens(doorsteps: [number, number][]): Set<number> {
        const { tiles } = this.world;
        const pens = new Set<number>();
        const outside = new Set<number>();
        const seen = new Set<number>();
        for (const [start] of doorsteps) {
            if (seen.has(start)) continue;
            const inside = [start];
            seen.add(start);
            let fenced = false;
            let open = false;
            for (let k = 0; k < inside.length && !open; k++) {
                this.around(inside[k], (j) => {
                    if (tiles[j] === M.Fence || tiles[j] === M.Hedge) fenced = true;
                    else if (tiles[j] === M.Empty || outside.has(j)) open = true;
                    else if (!seen.has(j) && this.buildingAt[j] < 0 && tiles[j] !== M.Water) {
                        seen.add(j);
                        inside.push(j);
                    }
                });
                if (inside.length > PEN_CELLS) open = true;
            }
            if (open) for (const i of inside) outside.add(i);
            else if (fenced) for (const i of inside) pens.add(i);
        }
        return pens;
    }

    /** Crops and bare soil side by side make a field, once there is a barn to work it from. */
    private findFields(): void {
        const { w, tiles } = this.world;
        const barns = this.buildings.filter((b) => b.kind === "barn");
        this.fields = [];
        if (barns.length === 0) return;
        for (const cells of this.groups((t) => t === M.Soil || t === M.Flower)) {
            const soil = cells.reduce((n, i) => n + (tiles[i] === M.Soil ? 1 : 0), 0);
            if (cells.length < 80 || soil * 5 < cells.length) continue;
            const far = (a: number, b: number) => Math.abs((a % w) - (b % w)) + Math.abs(((a / w) | 0) - ((b / w) | 0));
            if (barns.some((b) => far(b.key, cells[0]) < FARMLAND)) this.fields.push({ cells });
        }
    }

    private findStrips(): void {
        this.strips = this.groups((t) => t === M.Runway).flatMap((g) => {
            const across = this.strip(g, true);
            const down = this.strip(g, false);
            const strip = !down || (across && across.length >= down.length) ? across : down;
            if (strip) this.serve(strip, g);
            return strip ?? [];
        });
    }

    /**
     * A runway is a straight band that is long enough to land on. The same
     * pixels can also be drawn beside it, as taxiways and somewhere to park.
     */
    private strip(group: number[], horizontal: boolean): Strip | null {
        const { w } = this.world;
        // The longest stretch in each line, along the way the runway would point.
        const lines = new Map<number, [number, number]>();
        const open = new Map<number, [number, number]>();
        const at = (i: number) => (horizontal ? [i % w, (i / w) | 0] : [(i / w) | 0, i % w]);
        for (const [along, line] of group.map(at).sort((a, b) => a[0] - b[0])) {
            const run = open.get(line);
            // A stray pixel or two of something else does not close a runway.
            if (run && along - run[1] <= 3) run[1] = along;
            else open.set(line, [along, along]);
            const now = open.get(line)!;
            const best = lines.get(line);
            if (!best || now[1] - now[0] >= best[1] - best[0]) lines.set(line, [now[0], now[1]]);
        }
        const size = ([a, b]: [number, number]) => b - a + 1;
        const longest = Math.max(...[...lines.values()].map(size));
        if (longest < MIN_RUNWAY) return null;
        const middle = [...lines.keys()].sort((a, b) => a - b).find((line) => size(lines.get(line)!) === longest)!;
        // A wide apron can be nearly as long as the runway, so look again more strictly if the band is too fat.
        for (const share of [0.8, 0.97]) {
            const long = (line: number) => lines.has(line) && size(lines.get(line)!) >= longest * share;
            let first = middle;
            let last = middle;
            while (long(first - 1)) first--;
            while (long(last + 1)) last++;
            const width = last - first + 1;
            let [from, to] = [-Infinity, Infinity];
            for (let line = first; line <= last; line++) {
                from = Math.max(from, lines.get(line)![0]);
                to = Math.min(to, lines.get(line)![1]);
            }
            const length = to - from + 1;
            if (length < MIN_RUNWAY || width * 3 > length) continue;
            const place = horizontal ? { x: from, y: first } : { x: first, y: from };
            return { ...place, length, width, horizontal, service: "airstrip", building: -1, stands: [] };
        }
        return null;
    }

    /** Finds the building that looks after a runway, and where planes can park. */
    private serve(strip: Strip, group: number[]): void {
        const { w, h } = this.world;
        const [sw, sh] = strip.horizontal ? [strip.length, strip.width] : [strip.width, strip.length];
        const consider = (i: number) => {
            const k = this.buildingAt[i];
            const b = this.buildings[k];
            if (b && b.kind !== "barn" && b.cells >= 20 && b.cells > (this.buildings[strip.building]?.cells ?? 0)) strip.building = k;
        };
        for (let y = Math.max(0, strip.y - AIRSIDE); y < Math.min(h, strip.y + sh + AIRSIDE); y++) {
            for (let x = Math.max(0, strip.x - AIRSIDE); x < Math.min(w, strip.x + sw + AIRSIDE); x++) {
                consider(y * w + x);
            }
        }
        // Or it can stand further back, at the edge of the paving where planes park.
        for (const i of group) {
            for (const step of [-3 * w, -3, 3, 3 * w]) consider(i + step);
        }
        const terminal = this.buildings[strip.building];
        if (!terminal) return;
        const big = terminal.cells >= AIRPORT_BUILDING && strip.length >= AIRPORT_RUNWAY;
        strip.service = big ? "airport" : "airfield";
        Object.assign(terminal, { kind: "terminal", people: 0, jobs: Math.ceil(terminal.cells / (big ? 12 : 25)) });

        const paved = new Set(group);
        for (const i of group) {
            const x = i % w;
            const y = (i / w) | 0;
            if (x >= strip.x && y >= strip.y && x < strip.x + sw && y < strip.y + sh) paved.delete(i);
        }
        const clear = (i: number, r: number) => {
            const x = i % w;
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) if (x + dx < 0 || x + dx >= w || !paved.has(i + dy * w + dx)) return false;
            }
            return true;
        };
        const door = terminal.doors[0];
        const gap = (i: number) => Math.abs((i % w) - (door % w)) + Math.abs(((i / w) | 0) - ((door / w) | 0));
        const near = [...paved].sort((a, b) => gap(a) - gap(b));
        for (const reach of [5, 3]) {
            for (const cell of near) {
                const x = cell % w;
                const y = (cell / w) | 0;
                const taken = strip.stands.some((s) => Math.max(Math.abs((s.cell % w) - x), Math.abs(((s.cell / w) | 0) - y)) <= s.reach + reach);
                if (taken || !clear(cell, reach)) continue;
                strip.stands.push({ cell, reach, ...this.towards(cell, strip.building) });
                if (strip.stands.length === 8) return;
            }
        }
    }

    /** The way to face a building from a cell: whichever straight line meets it first, or up. */
    private towards(cell: number, building: number): { dx: number; dy: number } {
        const { w, h } = this.world;
        for (let step = 1; step < 30; step++) {
            for (let d = 0; d < 4; d++) {
                const x = (cell % w) + DX[d] * step;
                const y = ((cell / w) | 0) + DY[d] * step;
                if (x >= 0 && y >= 0 && x < w && y < h && this.buildingAt[y * w + x] === building) return { dx: DX[d], dy: DY[d] };
            }
        }
        return { dx: 0, dy: -1 };
    }
}
