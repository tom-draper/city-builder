import { type Habitat, type Meadow, PLOT, type Wood } from "../world/habitat";
import { isRoad } from "../world/layout";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
import type { Simulation } from "./simulation";

export type WildKind = "rabbit" | "deer" | "fox";
export const WILD: WildKind[] = ["rabbit", "deer", "fox"];
export type Wild = {
    kind: WildKind;
    x: number;
    y: number;
    tx: number;
    ty: number;
    wait: number;
    left: boolean;
    /** Seconds until it is fully grown. */
    young: number;
    /** Down its burrow or lying up in the trees, out of sight. */
    indoors: boolean;
    /** The square of land it lives on. */
    home: number;
    /** Some come out at any hour, others only at the right time of day. */
    bold: number;
    /** Seconds left of running from something. */
    fright: number;
    /** Seconds left before it is gone for good, or null while it is staying. */
    going: number | null;
    /** Cells to follow, for a fox on its rounds. */
    path: number[];
};
type Range = { plots: Set<number>; room: number };

/** What each animal asks of the land. The readout quotes these, so the player can work towards them. */
export const RABBITS = { flowers: 40, grass: 300, cover: 25 };
export const DEER = { trees: 500, grazing: 150 };
export const FOX = { trees: 300, rabbits: 4 };
/** How far a fox will go for rabbits, in cells. */
const HUNT = 90;
/** Land has to stay right for this many seconds before anything dares move in. */
const SETTLE = 40;
const TICK = 5;
const ARRIVED: Record<WildKind, string> = {
    rabbit: "Rabbits have moved into the meadow.",
    deer: "Deer have found the woods.",
    fox: "A fox has come for the rabbits.",
};
const LEFT: Record<WildKind, string> = { rabbit: "The rabbits have left.", deer: "The deer have left.", fox: "The fox has left." };
const PACE: Record<WildKind, number> = { rabbit: 2.2, deer: 1.3, fox: 2.6 };
const FLIGHT: Record<WildKind, number> = { rabbit: 8, deer: 9, fox: 7 };
/** How near something can come before they run. */
const NERVES: Record<WildKind, number> = { rabbit: 7, deer: 13, fox: 5 };

/** Rabbits, deer and foxes. Nobody brings them, they come when the land suits them and go when it stops. */
export class Wilds {
    animals: Wild[] = [];
    private ranges: Record<WildKind, Range[]> = { rabbit: [], deer: [], fox: [] };
    /** How long each square has suited each kind. */
    private readonly age: Record<WildKind, Float32Array>;

    constructor(private sim: Simulation, private habitat: Habitat) {
        const plots = () => new Float32Array(habitat.w * habitat.h);
        this.age = { rabbit: plots(), deer: plots(), fox: plots() };
    }

    count(kind: WildKind, plots?: readonly number[]): number {
        return this.animals.filter((a) => a.kind === kind && a.going === null && (!plots || plots.includes(a.home))).length;
    }

    /** How many live in or around this piece of land. Deer that sleep in a wood spend their days beside it. */
    living(kind: WildKind, plots: readonly number[]): number {
        const range = this.ranges[kind].find((r) => plots.some((p) => r.plots.has(p)));
        return range ? this.count(kind, [...range.plots]) : 0;
    }

    reset(): void {
        this.animals = [];
        for (const kind of WILD) this.age[kind].fill(0);
    }

    worldChanged(): void {
        const { habitat } = this;
        this.ranges.rabbit = habitat.meadows.filter(meadowReady).map((m) => ({ plots: new Set(m.plots), room: Math.min(10, Math.floor(m.grass / 60)) }));
        this.ranges.deer = habitat.woods.filter(woodReady).map((w) => ({
            plots: new Set([...w.plots, ...w.plots.flatMap((p) => habitat.around(p))].filter((p) => !habitat.disturbed(p))),
            room: Math.min(7, 2 + Math.floor((w.quiet - DEER.trees) / 200)),
        }));
        this.findDens();
        for (const kind of WILD) this.settleIn(kind);
        for (const a of this.animals) {
            if (!a.indoors && !this.passable(a.kind, a.x, a.y)) a.going ??= 0.5;
        }
    }

    /** Foxes live in any fair-sized wood within reach of enough rabbits, biggest first, until the rabbits are spoken for. */
    private findDens(): void {
        let spare = Math.floor(this.count("rabbit") / FOX.rabbits);
        this.ranges.fox = [];
        const woods = this.habitat.woods.filter((w) => w.trees >= FOX.trees).sort((a, b) => b.trees - a.trees);
        for (const w of woods) {
            if (spare === 0) return;
            if (this.preyNear(w) < FOX.rabbits) continue;
            const room = Math.min(spare, w.trees >= 1200 ? 2 : 1);
            spare -= room;
            this.ranges.fox.push({ plots: new Set(w.plots), room });
        }
    }

    /** Rabbits a fox living in this wood could get to. */
    preyNear(wood: Wood): number {
        const { habitat } = this;
        const reach = HUNT / PLOT;
        return this.animals.filter((a) => a.kind === "rabbit" && a.going === null && wood.plots.some((p) =>
            Math.abs((p % habitat.w) - (a.home % habitat.w)) < reach && Math.abs(((p / habitat.w) | 0) - ((a.home / habitat.w) | 0)) < reach)).length;
    }

    /** Finds each animal its patch again after an edit. Those with nowhere left to live move off. */
    private settleIn(kind: WildKind): void {
        const ranges = this.ranges[kind];
        for (const a of this.animals) {
            if (a.kind !== kind || a.going !== null || ranges.some((r) => r.plots.has(a.home))) continue;
            const near = this.habitat.around(a.home).find((p) => ranges.some((r) => r.plots.has(p)));
            if (near === undefined) this.drive(a);
            else a.home = near;
        }
    }

    private drive(a: Wild): void {
        a.going = between(3, 7);
        a.fright = 9;
        if (this.count(a.kind) === 0) this.sim.announce(LEFT[a.kind]);
    }

    /** Fills the land with what it can hold, or with as many as there were when the city was saved. */
    stock(saved?: Partial<Record<WildKind, number>>): void {
        for (const kind of WILD) {
            if (kind === "fox") this.findDens();
            let left = saved ? saved[kind] ?? 0 : Infinity;
            for (const r of this.ranges[kind]) {
                for (let k = this.count(kind, [...r.plots]); k < r.room && left > 0; k++, left--) this.add(kind, r);
                if (!saved) for (const p of r.plots) this.age[kind][p] = SETTLE;
            }
        }
    }

    update(dt: number): void {
        if (this.sim.every("wilds", TICK, dt)) this.keep();
        if (this.animals.length === 0) return;
        if (this.sim.every("nerves", 0.3, dt)) this.watch();
        for (const a of this.animals) this.roam(a, dt);
        this.animals = this.animals.filter((a) => a.going === null || a.going > 0);
    }

    /** Lets animals arrive, breed and drift away, a few at a time. */
    private keep(): void {
        const { sim } = this;
        this.findDens();
        this.settleIn("fox");
        for (const kind of WILD) {
            const age = this.age[kind];
            const suits = new Set(this.ranges[kind].flatMap((r) => [...r.plots]));
            for (let p = 0; p < age.length; p++) age[p] = suits.has(p) ? age[p] + TICK : 0;
            for (const r of this.ranges[kind]) {
                const mine = this.animals.filter((a) => a.kind === kind && a.going === null && r.plots.has(a.home));
                if (mine.length > r.room) {
                    this.drive(mine[mine.length - 1]);
                    continue;
                }
                if (mine.length === r.room || Math.max(...[...r.plots].map((p) => age[p])) < SETTLE) continue;
                if (mine.length === 0) {
                    // Two turn up together, except for a fox, which hunts alone.
                    if (Math.random() > 0.3) continue;
                    const first = this.add(kind, r);
                    if (kind !== "fox") this.add(kind, r, first);
                    sim.announce(ARRIVED[kind]);
                    continue;
                }
                const grown = mine.filter((a) => a.young <= 0);
                const breeding = sim.clock.season === 0 || (kind === "rabbit" && sim.clock.season === 1);
                if (breeding && grown.length > 1 && mine.length - grown.length < grown.length && Math.random() < (kind === "rabbit" ? 0.25 : 0.1)) {
                    this.add(kind, r, pick(grown)).young = kind === "rabbit" ? 90 : 420;
                } else if (Math.random() < 0.04) this.add(kind, r);
            }
        }
    }

    private add(kind: WildKind, range: Range, beside?: Wild): Wild {
        const home = beside?.home ?? this.spot(kind, range);
        const a: Wild = {
            kind, x: 0, y: 0, tx: 0, ty: 0, wait: between(0, 6), left: Math.random() < 0.5, young: 0, indoors: true, home,
            bold: Math.random(), fright: 0, going: null, path: [],
        };
        this.animals.push(a);
        return a;
    }

    /** Somewhere in the range with ground to stand on. */
    private spot(kind: WildKind, range: Range): number {
        const plots = [...range.plots].filter((p) => this.stand(kind, p));
        return pick(plots.length ? plots : [...range.plots])!;
    }

    /** A free cell in a square. */
    private stand(kind: WildKind, plot: number): { x: number; y: number } | null {
        for (let tries = 0; tries < 10; tries++) {
            const x = ((plot % this.habitat.w) + Math.random()) * PLOT;
            const y = (((plot / this.habitat.w) | 0) + Math.random()) * PLOT;
            if (this.passable(kind, x, y)) return { x, y };
        }
        return null;
    }

    private passable(kind: WildKind, x: number, y: number): boolean {
        const t = this.sim.world.at(Math.floor(x), Math.floor(y));
        if (t === M.Grass || t === M.Flower || t === M.Soil || t === M.Sand || t === M.Tree) return true;
        return (t === M.Hedge && kind !== "deer") || (kind === "fox" && (t === M.Path || isRoad(t)));
    }

    /** Rabbits and deer are out at either end of the day, and foxes at night. */
    private about(a: Wild): boolean {
        const { hour } = this.sim.clock;
        if (this.sim.weather > 0.85) return a.kind === "deer";
        if (a.kind === "fox") return hour > 20 || hour < 5.5;
        if (a.kind === "rabbit") return (hour > 4.5 && hour < 9.5) || (hour > 16 && hour < 21) || (a.bold < 0.3 && hour > 9 && hour < 17);
        return hour < 10.5 || hour > 15 || a.bold < 0.4;
    }

    /** Everyone who is out keeps an eye open for people, traffic and one another. */
    private watch(): void {
        const { sim } = this;
        const foxes = this.animals.filter((a) => a.kind === "fox" && !a.indoors);
        const low = sim.planes.filter((p) => p.speed > 4 && p.altitude < 7);
        for (const a of this.animals) {
            if (a.indoors || a.fright > 0) continue;
            const scare = (things: readonly { x: number; y: number }[], reach: number) => things.some((t) => this.alarm(a, t.x, t.y, reach));
            const near = NERVES[a.kind];
            if (scare(low, 14)) continue;
            if (sim.walkers.some((p) => this.alarm(a, p.mover.x, p.mover.y, near))) continue;
            if (sim.cars.some((c) => !c.parked && this.alarm(a, c.mover.x, c.mover.y, near))) continue;
            if (a.kind === "rabbit") scare(foxes, 6);
        }
    }

    /** Something at a point startles whatever is within reach of it. */
    startle(x: number, y: number, reach: number): void {
        for (const a of this.animals) if (!a.indoors) this.alarm(a, x, y, reach);
    }

    private alarm(a: Wild, x: number, y: number, reach: number): boolean {
        const [dx, dy] = [a.x - x, a.y - y];
        const d = Math.hypot(dx, dy);
        if (d >= reach) return false;
        const angle = Math.atan2(dy, dx) + between(-0.5, 0.5);
        const run = between(12, 20);
        a.fright = between(2, 3.5);
        a.path = [];
        a.tx = a.x + Math.cos(angle) * run;
        a.ty = a.y + Math.sin(angle) * run;
        return true;
    }

    private roam(a: Wild, dt: number): void {
        a.young -= dt;
        a.wait -= dt;
        if (a.going !== null) a.going -= dt;
        if (a.indoors) {
            if (a.going !== null) a.going = 0;
            if (a.wait > 0 || !this.about(a)) return;
            const out = this.stand(a.kind, a.home);
            a.wait = between(1, 5);
            if (!out) return;
            Object.assign(a, { x: out.x, y: out.y, tx: out.x, ty: out.y, indoors: false });
            return;
        }
        const scared = a.fright > 0;
        if (scared) {
            a.fright -= dt;
            // A rabbit that has got clear goes to ground.
            if (a.fright <= 0 && a.kind === "rabbit" && a.going === null) return this.hide(a, between(6, 20));
        }
        if (a.path.length > 0 && Math.hypot(a.tx - a.x, a.ty - a.y) < 0.3) {
            const next = a.path.shift()!;
            const { w } = this.sim.world;
            a.tx = (next % w) + 0.5;
            a.ty = ((next / w) | 0) + 0.5;
        }
        const [dx, dy] = [a.tx - a.x, a.ty - a.y];
        const d = Math.hypot(dx, dy);
        if (d > 0.1) {
            const step = Math.min(d, (scared ? FLIGHT[a.kind] : PACE[a.kind]) * dt);
            const [vx, vy] = [(dx / d) * step, (dy / d) * step];
            // Slide along whatever is in the way.
            const [x, y] = this.passable(a.kind, a.x + vx, a.y + vy) ? [vx, vy] : this.passable(a.kind, a.x + vx, a.y) ? [vx, 0] : this.passable(a.kind, a.x, a.y + vy) ? [0, vy] : [0, 0];
            if (Math.abs(x) + Math.abs(y) > 0.001) {
                a.x += x;
                a.y += y;
                if (Math.abs(dx) > 0.3) a.left = dx < 0;
                return;
            }
            a.tx = a.x;
            a.ty = a.y;
            a.path = [];
        }
        if (scared || a.wait > 0) return;
        if (!this.about(a)) {
            if (this.at(a) === a.home || this.habitat.around(a.home).includes(this.at(a))) return this.hide(a, between(2, 30));
            this.head(a, a.home);
        } else if (a.kind === "fox") this.prowl(a);
        else this.graze(a);
    }

    private at(a: Wild): number {
        return this.habitat.plot(a.x, a.y);
    }

    private hide(a: Wild, seconds: number): void {
        a.indoors = true;
        a.wait = seconds;
        a.path = [];
    }

    /** Makes for a square, by a way round if there is one. */
    private head(a: Wild, plot: number): void {
        const to = this.stand(a.kind, plot);
        const { w } = this.sim.world;
        a.wait = between(0.5, 2);
        if (!to) return this.hide(a, 10);
        const cell = (x: number, y: number) => Math.floor(y) * w + Math.floor(x);
        const cost = (i: number) => (this.passable(a.kind, i % w, (i / w) | 0) ? (isRoad(this.sim.world.tiles[i]) ? 3 : 1) : Infinity);
        const path = this.sim.paths.find(cell(a.x, a.y), cell(to.x, to.y), cost, 9000);
        if (path) a.path = path;
        else if (plot === a.home) this.hide(a, 10);
    }

    /** Rabbits potter about near the burrow. Deer drift along together behind the first of them. */
    private graze(a: Wild): void {
        const range = this.ranges[a.kind].find((r) => r.plots.has(a.home));
        if (!range) return;
        const lead = a.kind === "deer" ? this.animals.find((o) => o.kind === "deer" && !o.indoors && o.going === null && range.plots.has(o.home)) : undefined;
        const reach = a.kind === "deer" ? 9 : 5;
        const from = lead && lead !== a ? lead : a;
        for (let tries = 0; tries < 8; tries++) {
            const [x, y] = [from.x + between(-reach, reach), from.y + between(-reach, reach) * 0.8];
            if (!range.plots.has(this.habitat.plot(x, y)) || !this.passable(a.kind, x, y)) continue;
            // They feed on the grass, and only stop under the trees when there is none.
            if (tries < 6 && this.sim.world.at(Math.floor(x), Math.floor(y)) === M.Tree) continue;
            if (this.animals.some((o) => o !== a && !o.indoors && Math.hypot(o.tx - x, o.ty - y) < 2.5)) continue;
            a.tx = x;
            a.ty = y;
            break;
        }
        if (!range.plots.has(this.at(a))) this.head(a, a.home);
        a.wait = a.kind === "deer" ? between(4, 12) : between(1.5, 6);
    }

    /** A fox goes after rabbits, and looks round the back of people's houses. */
    private prowl(a: Wild): void {
        const { sim } = this;
        const prey = pick(this.animals.filter((o) => o.kind === "rabbit" && Math.hypot(o.x - a.x, o.y - a.y) < HUNT && !o.indoors));
        const door = pick(sim.layout.buildings.filter((b) => b.doors.length > 0).map((b) => b.doors[0]).filter((i) => Math.hypot((i % sim.world.w) - a.x, ((i / sim.world.w) | 0) - a.y) < HUNT));
        if (prey && Math.random() < 0.5) this.head(a, this.at(prey));
        else if (door !== undefined && Math.random() < 0.6) this.head(a, this.habitat.plot(door % sim.world.w, (door / sim.world.w) | 0));
        else this.head(a, pick(this.habitat.around(this.at(a)))!);
        a.wait = between(3, 9);
    }
}

export function meadowReady(m: Meadow): boolean {
    return m.flowers >= RABBITS.flowers && m.grass >= RABBITS.grass && m.cover >= RABBITS.cover;
}

export function woodReady(w: Wood): boolean {
    return w.quiet >= DEER.trees && w.grazing >= DEER.grazing;
}
