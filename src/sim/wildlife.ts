import type { Habitat, Pond } from "../world/habitat";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
import type { Simulation } from "./simulation";

export type AnimalKind = "sheep" | "cow" | "horse";
export type Animal = {
    kind: AnimalKind;
    /** The barn it belongs to, by key. */
    barn: number;
    x: number;
    y: number;
    tx: number;
    ty: number;
    wait: number;
    left: boolean;
    /** Seconds until it is fully grown. */
    young: number;
    indoors: boolean;
    lying: boolean;
};

/** Where a herd is grazing, and until when. `run` is how long it keeps running for. */
type Herd = { x: number; y: number; until: number; run: number };
/** The grass a barn has, whether it is fenced all round, and whether there is water to drink. */
export type Farm = { cells: number[]; fenced: boolean; water: boolean };

export type BirdKind = "songbird" | "gull" | "goose" | "duck";
export type Bird = {
    kind: BirdKind;
    x: number;
    y: number;
    vx: number;
    vy: number;
    /** Cells above the ground, which is how far off its shadow falls. */
    height: number;
    phase: number;
    /** Where it settles, while it is sitting or coming in to land. */
    perch: { x: number; y: number } | null;
    small: boolean;
};

type Flock = {
    kind: BirdKind;
    birds: Bird[];
    /** What the birds gather round while they fly. */
    x: number;
    y: number;
    goal: number;
    flying: boolean;
    wait: number;
    /** Direction of travel, for geese passing over. */
    vx: number;
    vy: number;
};

const MAX_ANIMALS = 90;
/** Pasture each kind of farm animal wants before the first one comes, and for every one after. */
export const PASTURE: Record<AnimalKind, { least: number; each: number }> = {
    sheep: { least: 60, each: 16 },
    cow: { least: 250, each: 28 },
    horse: { least: 400, each: 60 },
};
/** How far cows will go for a drink. */
const DRINK = 12;
/** How close each kind keeps to the others, and how fast it walks and runs. */
const HABITS: Record<AnimalKind, { apart: number; walk: number; run: number }> = {
    sheep: { apart: 4, walk: 1.2, run: 4 },
    cow: { apart: 11, walk: 0.9, run: 2 },
    horse: { apart: 7, walk: 1.8, run: 7 },
};
const BIGGEST_HERD = 14;

/** Trees in a wood, sand along the shore and water in a pond before birds will live there. */
export const SONGBIRDS = 120;
export const GULLS = 40;
export const DUCKS = { water: 80, green: 0.7, planted: 0.25 };
/** Somewhere has to stay right for this many seconds before any birds come. */
const SETTLE = 40;
/** Seconds between animals arriving at a barn. */
const HEAD = 12;
type Resident = Exclude<BirdKind, "goose">;
const RESIDENT: Resident[] = ["songbird", "gull", "duck"];
const ARRIVED: Record<Resident, string> = {
    songbird: "Songbirds are nesting in the woods.",
    gull: "Gulls have found the shore.",
    duck: "Ducks have settled on the pond.",
};

export function pondReady(p: Pond): boolean {
    return p.cells.length >= DUCKS.water && p.green >= DUCKS.green && p.planted >= DUCKS.planted;
}

/** Herds, and birds. Birds need the right woods and water. Herds need somebody to keep them. */
export class Wildlife {
    animals: Animal[] = [];
    private herds = new Map<number, Herd>();
    private fields = new Map<number, Farm>();
    private flocks: Flock[] = [];
    /** Trees in woods big enough for birds. */
    private trees: number[] = [];
    private ponds: number[][] = [];
    private sea: number[] = [];
    /** Seconds each kind of bird has had somewhere to live. */
    private suited: Partial<Record<BirdKind, number>> = {};

    constructor(private sim: Simulation, private habitat: Habitat) {}

    get birds(): Bird[] {
        return this.flocks.flatMap((f) => f.birds);
    }

    reset(): void {
        this.animals = [];
        this.flocks = [];
        this.suited = {};
        this.herds.clear();
    }

    worldChanged(): void {
        const { sim, habitat } = this;
        const { layout, world } = sim;
        this.fields.clear();
        for (let i = 0; i < layout.pasture.length; i++) {
            const barn = layout.pasture[i] ? layout.buildings[layout.herdAt[i]] : undefined;
            if (!barn) continue;
            const farm = this.fields.get(barn.key);
            if (farm) farm.cells.push(i);
            else this.fields.set(barn.key, { cells: [i], fenced: layout.fenced.has(layout.herdAt[i]), water: false });
        }
        for (const farm of this.fields.values()) farm.water = this.watered(farm.cells);
        this.trees = habitat.woods.filter((w) => w.trees >= SONGBIRDS).flatMap((w) => w.cells);
        this.ponds = habitat.ponds.filter(pondReady).map((p) => p.cells);
        this.sea = habitat.sea;
        this.animals = this.animals.filter((a) => this.fields.has(a.barn) && (a.indoors || this.grazing(a.x, a.y)));
        for (const f of this.flocks) {
            if (f.flying) continue;
            const wants = f.kind === "duck" ? M.Water : M.Tree;
            const spoiled = f.kind === "duck" && !this.pondOf(f);
            if (spoiled || (f.kind !== "gull" && f.birds.some((b) => b.perch && world.at(Math.floor(b.x), Math.floor(b.y)) !== wants))) this.scatter(f);
        }
    }

    update(dt: number): void {
        this.keepHerds(dt);
        for (const a of this.animals) this.roam(a, dt);
        this.keepFlocks(dt);
        if (this.sim.every("startled", 0.4, dt)) {
            for (const p of this.sim.planes) if (p.speed > 4 && p.altitude < 7) this.startle(p.x, p.y, 13);
        }
        for (const f of this.flocks) this.fly(f, dt);
        this.flocks = this.flocks.filter((f) => f.birds.length > 0);
    }

    /** Fills every barn that is worked and every wood and pond, or brings back what lived here when the city was saved. */
    stock(saved?: Record<string, number>): void {
        const heads = saved?.herd ?? MAX_ANIMALS;
        for (let k = 0; k < BIGGEST_HERD && this.animals.length < heads; k++) this.keepHerds(HEAD + 1);
        for (const kind of RESIDENT) {
            const room = this.room(kind);
            if (!saved) this.suited[kind] = SETTLE;
            for (let left = saved ? saved[kind] ?? 0 : room * 6, k = 0; left > 0 && k < room; k++, left -= 6) this.arrive(kind, Math.min(6, left));
        }
    }

    /** A noise or a shadow close by puts birds up, and sets a herd running. */
    startle(x: number, y: number, reach: number): void {
        for (const a of this.animals) {
            const herd = this.herds.get(a.barn);
            if (a.indoors || !herd || herd.run > 0 || Math.abs(a.x - x) > reach || Math.abs(a.y - y) > reach) continue;
            this.bolt(a.barn, herd, x, y);
        }
        for (const f of this.flocks) {
            if (!f.flying && f.kind !== "goose" && f.birds.some((b) => Math.abs(b.x - x) < reach && Math.abs(b.y - y) < reach)) this.scatter(f);
        }
    }

    // Herds

    farm(barn: number): Farm | undefined {
        return this.fields.get(barn);
    }

    /** The best animals a farm is fit for. Horses need a proper paddock, cows need a drink, and sheep will do with less. */
    suits(farm: Farm): AnimalKind | null {
        const n = farm.cells.length;
        if (farm.fenced && n >= PASTURE.horse.least) return "horse";
        if (farm.water && n >= PASTURE.cow.least) return "cow";
        return n >= PASTURE.sheep.least ? "sheep" : null;
    }

    private watered(cells: number[]): boolean {
        const { world } = this.sim;
        for (let k = 0; k < cells.length; k += 9) {
            const [x, y] = [cells[k] % world.w, (cells[k] / world.w) | 0];
            for (let dy = -DRINK; dy <= DRINK; dy += 2) for (let dx = -DRINK; dx <= DRINK; dx += 2) if (world.at(x + dx, y + dy) === M.Water) return true;
        }
        return false;
    }

    /** The whole herd makes for the grass furthest from whatever it was. */
    private bolt(barn: number, herd: Herd, x: number, y: number): void {
        const { w } = this.sim.world;
        const cells = this.fields.get(barn)?.cells ?? [];
        let far = 0;
        for (let k = 0; k < 12; k++) {
            const i = pick(cells);
            if (i === undefined) return;
            const [cx, cy] = [(i % w) + 0.5, ((i / w) | 0) + 0.5];
            const d = Math.hypot(cx - x, cy - y);
            if (d > far) [far, herd.x, herd.y] = [d, cx, cy];
        }
        herd.run = between(3, 6);
        herd.until = this.sim.time + between(20, 50);
        for (const a of this.animals) if (a.barn === barn) Object.assign(a, { wait: a.indoors ? a.wait : 0, lying: false, tx: a.x, ty: a.y });
    }

    private grazing(x: number, y: number): boolean {
        const { world, layout } = this.sim;
        return world.inside(Math.floor(x), Math.floor(y)) && layout.pasture[Math.floor(y) * world.w + Math.floor(x)] > 0;
    }

    /** Out from first light, and in for the night or for a downpour. */
    private get inForNight(): boolean {
        const { clock, weather } = this.sim;
        return clock.hour < 6.2 || clock.hour > 19.5 || weather > 0.85;
    }

    /** Each barn builds up one kind of animal, a head at a time, for as long as somebody works there. */
    private keepHerds(dt: number): void {
        const { sim } = this;
        const { layout, people, clock, world } = sim;
        for (const [key, farm] of this.fields) {
            const { cells } = farm;
            let herd = this.herds.get(key);
            if (!herd || sim.time > herd.until) {
                const near = pick(cells)!;
                herd = { x: (near % world.w) + 0.5, y: ((near / world.w) | 0) + 0.5, until: sim.time + between(20, 50), run: 0 };
                this.herds.set(key, herd);
            }
            herd.run -= dt;
            if (!sim.every(`herd ${key}`, HEAD, dt)) continue;
            const barn = layout.building(key);
            const mine = this.animals.filter((a) => a.barn === key);
            if (!barn || !people.uses(layout.buildings.indexOf(barn))) {
                // Nobody left to look after them, so they are sold off.
                if (mine.length > 0 && people.count === 0) this.animals.splice(this.animals.indexOf(mine[0]), 1);
                continue;
            }
            const kind = this.suits(farm);
            const other = mine.find((a) => a.kind !== kind);
            if (other) {
                // The land suits something else now, so these go to market.
                this.animals.splice(this.animals.indexOf(other), 1);
                continue;
            }
            if (!kind) continue;
            // Horses kick up their heels now and then for no reason at all.
            if (kind === "horse" && !this.inForNight && Math.random() < 0.4) this.bolt(key, herd, herd.x, herd.y);
            const grown = mine.filter((a) => a.young <= 0).length;
            const room = Math.min(BIGGEST_HERD, Math.floor(cells.length / PASTURE[kind].each));
            const birth = clock.season === 0 && grown > 1 && mine.length - grown < grown / 2;
            if (this.animals.length >= MAX_ANIMALS || (grown >= room && !birth)) continue;
            const mother = birth ? pick(mine.filter((a) => a.young <= 0 && !a.indoors)) : undefined;
            if (birth && !mother && grown >= room) continue;
            this.animals.push({
                kind, barn: key, x: mother?.x ?? 0, y: mother?.y ?? 0, tx: mother?.x ?? 0, ty: mother?.y ?? 0,
                wait: between(0, 4), left: Math.random() < 0.5, young: mother ? 420 : 0, indoors: !mother, lying: false,
            });
            if (mine.length === 0) sim.announce({ sheep: "The farm has its first sheep.", cow: "The farm has its first cow.", horse: "The farm has its first horse." }[kind]);
        }
    }

    private roam(a: Animal, dt: number): void {
        const { sim } = this;
        const { layout, world } = sim;
        a.young -= dt;
        a.wait -= dt;
        const night = this.inForNight;
        if (a.indoors) {
            if (night || a.wait > 0) return;
            const out = pick((this.fields.get(a.barn)?.cells ?? []).filter((i) => layout.pasture[i] === 1));
            if (out === undefined) return;
            a.x = a.tx = (out % world.w) + 0.5;
            a.y = a.ty = ((out / world.w) | 0) + 0.5;
            a.indoors = false;
            a.wait = 0;
        }
        const [dx, dy] = [a.tx - a.x, a.ty - a.y];
        const d = Math.hypot(dx, dy);
        const habit = HABITS[a.kind];
        const herd = this.herds.get(a.barn);
        const running = !night && herd !== undefined && herd.run > 0;
        const step = (running ? habit.run : night ? Math.max(2, habit.walk) : habit.walk) * dt;
        // Cows lie down when rain is on the way.
        a.lying = a.kind === "cow" && !night && !running && d <= step && sim.rainSoon;
        if (a.lying) return;
        if (d > step) {
            const [x, y] = [a.x + (dx / d) * step, a.y + (dy / d) * step];
            if (this.grazing(x, y)) {
                a.x = x;
                a.y = y;
                if (Math.abs(dx) > 0.2) a.left = dx < 0;
                return;
            }
            a.tx = a.x;
            a.ty = a.y;
        }
        if (night) {
            // The pasture is numbered in steps from the barn, so downhill is home.
            const [cx, cy] = [Math.floor(a.x), Math.floor(a.y)];
            const here = layout.pasture[cy * world.w + cx];
            if (here <= 1) {
                a.indoors = true;
                a.wait = between(1, 25);
                return;
            }
            for (const [ox, oy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
                if (!world.inside(cx + ox, cy + oy)) continue;
                const n = layout.pasture[(cy + oy) * world.w + cx + ox];
                if (n > 0 && n < here) {
                    a.tx = cx + ox + 0.5;
                    a.ty = cy + oy + 0.5;
                    return;
                }
            }
            a.wait = 1;
            return;
        }
        if (a.wait > 0) return;
        // Graze a little, then keep up with the others.
        if (!herd) return;
        const [hx, hy] = [herd.x - a.x, herd.y - a.y];
        const away = Math.hypot(hx, hy);
        const apart = running ? 2.5 : habit.apart;
        const pull = away > apart ? Math.min(6, away - apart / 2) / away : 0;
        const x = a.x + hx * pull + between(-3, 3);
        const y = a.y + hy * pull + between(-2.5, 2.5);
        // Every point on the way must be pasture, so nobody hops a fence.
        const clear = [0.2, 0.4, 0.6, 0.8, 1].every((f) => this.grazing(a.x + (x - a.x) * f, a.y + (y - a.y) * f));
        const crowded = this.animals.some((o) => o !== a && !o.indoors && Math.abs(o.tx - x) < 2.2 && Math.abs(o.ty - y) < 1.2);
        if (clear && !crowded) {
            a.tx = x;
            a.ty = y;
            a.wait = running ? 0 : pull ? between(0.5, 3) : between(3, 12);
        } else a.wait = between(0.2, 1);
    }

    // Flocks

    private keepFlocks(dt: number): void {
        const { sim } = this;
        const { clock, weather } = sim;
        if (!sim.every("flocks", 5, dt)) return;
        for (const kind of RESIDENT) {
            const room = this.room(kind);
            const mine = this.flocks.filter((f) => f.kind === kind && f.goal >= 0);
            this.suited[kind] = room > 0 ? (this.suited[kind] ?? 0) + 5 : 0;
            if (mine.length > room) this.leave(mine[mine.length - 1]);
            if (this.suited[kind]! < SETTLE) continue;
            if (mine.length < room && Math.random() < 0.25) {
                this.arrive(kind, 2);
                sim.announce(ARRIVED[kind]);
                continue;
            }
            // Word gets about, and others join them.
            const small = mine.find((f) => !f.flying && f.birds.length < this.most(f));
            if (small && Math.random() < 0.3) this.join(small);
        }
        // Geese head south for the winter and come back in spring, by way of anywhere with woods and water.
        const landmark = this.trees.length > 0 && (this.sea.length > 0 || this.ponds.length > 0);
        if (landmark && (clock.season === 2 || clock.season === 0) && clock.darkness < 0.5 && weather < 0.4 && !this.flocks.some((f) => f.kind === "goose") && Math.random() < 0.12) this.migrate();
    }

    /** How many flocks the map can hold at this time of year. */
    private room(kind: Resident): number {
        const { habitat, sim } = this;
        const winter = sim.clock.season === 3;
        if (kind === "songbird") return Math.min(winter ? 2 : 4, habitat.woods.reduce((n, w) => n + (w.trees >= SONGBIRDS ? 1 + Math.floor(w.trees / 700) : 0), 0));
        if (kind === "duck") return winter ? 0 : Math.min(6, this.ponds.length);
        const fishing = sim.boats.some((b) => b.kind === "fishing");
        return this.sea.length === 0 ? 0 : Math.min(2, (habitat.beach >= GULLS ? 1 : 0) + (fishing ? 1 : 0));
    }

    private most(f: Flock): number {
        return f.kind === "duck" ? Math.min(6, 2 + Math.floor((this.pondOf(f)?.length ?? 0) / 60)) : f.kind === "gull" ? 6 : 9;
    }

    private pondOf(f: Flock): number[] | undefined {
        return this.ponds.find((p) => p.includes(f.goal));
    }

    private arrive(kind: Resident, birds: number): void {
        const pond = this.ponds.find((p) => !this.flocks.some((f) => f.kind === "duck" && this.pondOf(f) === p));
        const goal = pick(kind === "duck" ? pond ?? [] : kind === "gull" ? this.sea : this.trees);
        if (goal !== undefined) this.settle(kind, goal, birds);
    }

    private join(f: Flock): void {
        const perch = this.perchNear(f.kind, f.goal);
        // Ducklings turn up in spring, behind their mother.
        const small = f.kind === "duck" && this.sim.clock.season === 0;
        f.birds.push({ kind: f.kind, x: perch.x, y: perch.y, vx: 1, vy: 0, height: 0, phase: Math.random() * 6, perch, small });
    }

    private settle(kind: BirdKind, goal: number, n: number): void {
        const { w } = this.sim.world;
        const [x, y] = [(goal % w) + 0.5, ((goal / w) | 0) + 0.5];
        const flock: Flock = { kind, birds: [], x, y, goal, flying: false, wait: between(5, 40), vx: 0, vy: 0 };
        for (let k = 0; k < n; k++) this.join(flock);
        this.flocks.push(flock);
        if (kind === "gull") this.scatter(flock);
    }

    private migrate(): void {
        const { w, h } = this.sim.world;
        const south = this.sim.clock.season === 2;
        const x = between(w * 0.1, w * 0.9);
        const y = south ? -12 : h + 12;
        const [vx, vy] = [between(-2.5, 2.5), (south ? 1 : -1) * between(7, 8.5)];
        const flock: Flock = { kind: "goose", birds: [], x, y, goal: -1, flying: true, wait: 0, vx, vy };
        const n = 7 + Math.floor(Math.random() * 7);
        for (let k = 0; k < n; k++) {
            const { x: ox, y: oy } = this.slot(k, vx, vy);
            flock.birds.push({ kind: "goose", x: x + ox, y: y + oy, vx, vy, height: 14, phase: k * 0.9, perch: null, small: false });
        }
        this.flocks.push(flock);
    }

    /** A place in the V behind the leader. */
    private slot(k: number, vx: number, vy: number): { x: number; y: number } {
        const row = Math.ceil(k / 2);
        const side = (k % 2 ? 1 : -1) * row * 2;
        const speed = Math.hypot(vx, vy);
        const [fx, fy] = [vx / speed, vy / speed];
        return { x: -fx * row * 2.2 - fy * side, y: -fy * row * 2.2 + fx * side };
    }

    /** A free place of the right sort within a few cells. */
    private perchNear(kind: BirdKind, goal: number): { x: number; y: number } {
        const { world } = this.sim;
        const wants = kind === "songbird" ? M.Tree : M.Water;
        const [gx, gy] = [goal % world.w, (goal / world.w) | 0];
        for (let tries = 0; tries < 12; tries++) {
            const x = gx + Math.round(between(-5, 5));
            const y = gy + Math.round(between(-4, 4));
            if (world.at(x, y) === wants) return { x: x + 0.5, y: y + 0.5 };
        }
        return { x: gx + 0.5, y: gy + 0.5 };
    }

    private scatter(f: Flock): void {
        const next = f.kind === "songbird" ? pick(this.trees) : f.kind === "duck" ? pick(this.pondOf(f) ?? []) : pick(this.sea);
        if (next === undefined) {
            // Nowhere left to settle here.
            f.vx = Math.random() < 0.5 ? -7 : 7;
            f.vy = between(-3, 3);
            f.goal = -1;
        } else f.goal = next;
        f.flying = true;
        f.wait = f.kind === "duck" ? 0 : between(6, 16);
        for (const b of f.birds) {
            b.perch = null;
            b.vx = between(-5, 5);
            b.vy = between(-5, 3);
        }
    }

    private fly(f: Flock, dt: number): void {
        const { sim } = this;
        const { w, h } = sim.world;
        f.wait -= dt;
        if (!f.flying) {
            if (f.kind === "duck") this.paddle(f, dt);
            else if (f.wait <= 0) {
                if (sim.clock.darkness < 0.5 && sim.weather < 0.6) this.scatter(f);
                else f.wait = 10;
            }
            return;
        }
        if (f.goal < 0) {
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.birds.forEach((b, k) => {
                const { x, y } = this.slot(k, f.vx, f.vy);
                const lag = Math.sin(sim.time * 0.7 + b.phase) * 0.4;
                b.vx = f.vx;
                b.vy = f.vy;
                b.x += (f.x + x + lag - b.x) * Math.min(1, dt * 3);
                b.y += (f.y + y - b.y) * Math.min(1, dt * 3);
                b.height += (14 - b.height) * Math.min(1, dt);
            });
            if (f.x < -40 || f.y < -40 || f.x > w + 40 || f.y > h + 40) f.birds = [];
            return;
        }

        let [gx, gy] = [(f.goal % w) + 0.5, ((f.goal / w) | 0) + 0.5];
        if (f.kind === "gull") {
            // A fishing boat hauling in its nets is worth following.
            const catches = sim.boats.filter((b) => b.kind === "fishing" && (b.stage === "stopped" || b.homeward) && !this.flocks.some((o) => o !== f && o.kind === "gull" && Math.hypot(o.x - b.x, o.y - b.y) < 6));
            const boat = catches.sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0];
            if (boat) {
                [gx, gy] = [boat.x, boat.y];
                f.wait = Math.max(f.wait, 3);
            }
        }
        const d = Math.hypot(gx - f.x, gy - f.y);
        const pace = Math.min(d, 6.5 * dt);
        if (d > 0.01) {
            f.x += ((gx - f.x) / d) * pace;
            f.y += ((gy - f.y) / d) * pace;
        }
        const landing = f.wait <= 0 && d < 3;
        let down = 0;
        for (const b of f.birds) {
            if (landing && !b.perch) b.perch = this.perchNear(f.kind, f.goal);
            // Songbirds wheel about in a tight bunch. Gulls glide round in wide circles.
            const [size, turn] = f.kind === "gull" ? [5.5, 0.9] : [2.8, 2.1];
            const spin = sim.time * turn + b.phase;
            const to = b.perch ?? { x: f.x + Math.cos(spin) * size * (0.6 + Math.sin(b.phase * 7) * 0.4), y: f.y + Math.sin(spin * 1.13) * size * 0.8 };
            const [dx, dy] = [to.x - b.x, to.y - b.y];
            const far = Math.hypot(dx, dy);
            if (b.perch && far < 0.6) {
                Object.assign(b, { x: b.perch.x, y: b.perch.y, height: 0, vx: 0, vy: 0 });
                down++;
                continue;
            }
            const top = b.perch ? Math.min(8, 2 + far * 2) : 9;
            const ease = Math.min(1, dt * (b.perch ? 6 : 2.5));
            b.vx += ((dx / (far || 1)) * top - b.vx) * ease;
            b.vy += ((dy / (far || 1)) * top - b.vy) * ease;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            const high = b.perch ? Math.min(5, far * 0.6) : f.kind === "duck" ? 3 : 6;
            b.height += (high - b.height) * Math.min(1, dt * 2);
        }
        if (landing && down === f.birds.length) {
            f.flying = false;
            f.wait = f.kind === "gull" ? between(10, 30) : between(20, 70);
        }
    }

    /** Ducks potter about their pond in a loose line behind the first. */
    private paddle(f: Flock, dt: number): void {
        const { world, clock } = this.sim;
        const wet = (x: number, y: number) => world.at(Math.floor(x), Math.floor(y)) === M.Water;
        if (clock.season === 3) return this.leave(f);
        f.birds.forEach((b, k) => {
            const lead = f.birds[k - 1];
            if (!lead && f.wait <= 0) {
                b.perch = this.perchNear("duck", this.sim.world.w * Math.floor(b.y) + Math.floor(b.x));
                f.wait = between(4, 14);
            }
            const to = lead ?? b.perch ?? b;
            const [dx, dy] = [to.x - b.x, to.y - b.y];
            const d = Math.hypot(dx, dy);
            const near = lead ? (b.small ? 1.3 : 2.2) : 0.4;
            if (d < near) {
                b.vx = b.vy = 0;
                return;
            }
            const speed = Math.min(1.1, d - near + 0.2);
            const [vx, vy] = [(dx / d) * speed, (dy / d) * speed];
            const x = wet(b.x + vx * dt * 3, b.y) ? vx : 0;
            const y = wet(b.x, b.y + vy * dt * 3) ? vy : 0;
            Object.assign(b, { vx: x, vy: y });
            b.x += x * dt;
            b.y += y * dt;
        });
    }

    private leave(f: Flock): void {
        Object.assign(f, { flying: true, goal: -1, vx: 3, vy: 7 });
    }
}
