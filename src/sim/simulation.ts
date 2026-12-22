import type { Building, Layout } from "../world/layout";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
import type { World } from "../world/world";
import { Clock } from "./clock";
import { Mover } from "./mover";
import { PathFinder, type StepCost } from "./path";
import { People, type Resident, type Walker } from "./people";
import { Airways, type Plane } from "./planes";
import { Traffic, type Vehicle } from "./traffic";

export type Boat = { mover: Mover; home: number; wait: number; heading: boolean };
export type Animal = { x: number; y: number; tx: number; ty: number; sheep: boolean; wait: number; left: boolean };
export type Bird = { x: number; y: number; vx: number; vy: number; phase: number };
export type Puff = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; dust: boolean };

const MAX = { boats: 24, animals: 80, birds: 40, puffs: 260 };

export class Simulation {
    readonly clock = new Clock();
    readonly people: People;
    readonly traffic: Traffic;
    readonly airways: Airways;
    boats: Boat[] = [];
    animals: Animal[] = [];
    birds: Bird[] = [];
    puffs: Puff[] = [];
    /** Seconds of simulated time, for animation. */
    time = 0;
    /** Rain or snow strength, 0 to 1. */
    weather = 0;
    /** How far the clouds have drifted. */
    readonly drift = { x: 0, y: 0 };
    private readonly breeze = Math.random() * 2000;
    /** Announcements nobody has read yet. */
    news: string[] = [];
    private readonly told = new Set<string>();
    private raining = false;
    private weatherTimer = 70;
    private timers: Record<string, number> = {};
    readonly paths: PathFinder;
    private boatStarts: number[] = [];
    private deepWater: number[] = [];
    private pasture: number[] = [];

    constructor(readonly world: World, readonly layout: Layout) {
        this.people = new People(this);
        this.traffic = new Traffic(this);
        this.airways = new Airways(this);
        this.paths = new PathFinder(world.w, world.h);
        this.worldChanged();
    }

    get cars(): Vehicle[] {
        return this.traffic.cars;
    }

    get walkers(): Walker[] {
        return this.people.walkers;
    }

    get planes(): Plane[] {
        return this.airways.planes;
    }

    /** Which way the wind is blowing, as a push of about one. It swings round slowly, and now and then turns right about. */
    get wind(): { x: number; y: number } {
        const t = this.time + this.breeze;
        const angle = 1.1 * Math.sin(t / 113) + 1.3 * Math.sin(t / 271);
        const force = 0.8 + 0.3 * Math.sin(t / 47) + this.weather * 0.7;
        return { x: Math.cos(angle) * force, y: Math.sin(angle) * force };
    }

    // Things people do that other parts of the city look after.

    /** Where to go to take a boat out, if there is one to spare. */
    boatFor(_who: Resident): number | null {
        return null;
    }

    castOff(_who: Resident): boolean {
        return false;
    }

    planeFor(who: Resident): number | null {
        return this.airways.book(who);
    }

    takeOff(who: Resident): boolean {
        return this.airways.board(who);
    }

    /** The airport flights are leaving from, if any are. */
    departures(): Building | null {
        const { hour } = this.clock;
        const strip = hour > 6 && hour < 21 && this.layout.strips.find((s) => this.airways.serves(s));
        return strip ? this.layout.buildings[strip.building] : null;
    }

    /** Call after the layout updates. Refreshes spawn points and clears anything left stranded. */
    worldChanged(): void {
        const { tiles } = this.world;
        this.boatStarts = this.layout.jetties.flatMap((j) => j.moorings);
        this.deepWater = [];
        this.pasture = [];
        for (let i = 0; i < tiles.length; i++) {
            if (this.layout.depth[i] >= 2) this.deepWater.push(i);
            if (this.layout.pasture[i]) this.pasture.push(i);
        }

        this.traffic.worldChanged();
        this.people.worldChanged();
        this.boats = this.boats.filter((b) => tiles[b.mover.tile] === M.Water);
        this.animals = this.animals.filter((a) => this.grazing(a.x, a.y));
        this.airways.worldChanged();
    }

    /** Removes everything alive, for when a different map is loaded. */
    reset(): void {
        this.people.reset();
        this.traffic.reset();
        this.traffic.worldChanged();
        this.boats = [];
        this.animals = [];
        this.birds = [];
        this.airways.reset();
        this.puffs = [];
        this.news = [];
        this.told.clear();
    }

    update(dt: number): void {
        this.time += dt;
        this.clock.advance(dt);
        this.updateWeather(dt);
        const { wind } = this;
        this.drift.x += wind.x * 2 * dt;
        this.drift.y += wind.y * 2 * dt;
        this.people.update(dt);
        this.traffic.update(dt);
        this.updateBoats(dt);
        this.updateAnimals(dt);
        this.airways.update(dt);
        this.updateBirds(dt);
        this.updateSmoke(dt);
    }

    /** Ages puffs separately so building dust still settles while paused. */
    updatePuffs(dt: number): void {
        for (const p of this.puffs) {
            p.age += dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
        }
        this.puffs = this.puffs.filter((p) => p.age < p.life);
    }

    dust(tile: number): void {
        const x = (tile % this.world.w) + Math.random();
        const y = ((tile / this.world.w) | 0) + Math.random();
        this.addPuff({ x, y, vx: between(-3, 3), vy: between(-4, -1), age: 0, life: between(0.25, 0.5), size: 1, dust: true });
    }

    private addPuff(p: Puff): void {
        if (this.puffs.length < MAX.puffs) this.puffs.push(p);
    }

    /** Tells the player about something the first time it happens. */
    announce(text: string): void {
        if (this.told.has(text)) return;
        this.told.add(text);
        this.news.push(text);
    }

    /** True once every `seconds`, tracked per name. */
    every(name: string, seconds: number, dt: number): boolean {
        const left = (this.timers[name] ?? seconds * Math.random()) - dt;
        this.timers[name] = left > 0 ? left : seconds;
        return left <= 0;
    }

    private grazing(x: number, y: number): boolean {
        return this.world.inside(x, y) && this.layout.pasture[Math.floor(y) * this.world.w + Math.floor(x)] > 0;
    }

    readonly far = (a: number, b: number): number => {
        const w = this.world.w;
        return Math.abs((a % w) - (b % w)) + Math.abs(((a / w) | 0) - ((b / w) | 0));
    };

    /** Runs ahead a little so a city that has just been opened is already busy. */
    warmUp(): void {
        const { hour, year } = this.clock;
        for (let k = 0; k < 250; k++) {
            this.update(0.1);
            this.updatePuffs(0.1);
            this.clock.hour = hour;
        }
        this.clock.year = year;
        this.news = [];
    }

    // Boats

    private readonly sailCost: StepCost = (to) => {
        if (this.world.tiles[to] !== M.Water) return Infinity;
        return this.layout.depth[to] >= 2 ? 1 : 3;
    };

    private updateBoats(dt: number): void {
        const day = this.clock.hour > 5 && this.clock.hour < 19;
        const wanted = Math.min(MAX.boats, Math.ceil(this.boatStarts.length / 12), Math.floor(this.people.count / 10));
        if (day && this.boatStarts.length > 0 && this.boats.length < wanted && this.every("boats", 3, dt)) {
            const start = pick(this.boatStarts)!;
            const path = this.voyage(start);
            if (path) this.boats.push({ mover: new Mover(path, this.world.w), home: start, wait: 0, heading: false });
        }
        for (const b of this.boats) {
            const m = b.mover;
            if (!m.done) {
                if (this.world.tiles[m.next!] !== M.Water) m.follow([m.tile]);
                else m.advance(2.6 * dt);
                if (m.done) b.wait = between(8, 40);
                continue;
            }
            b.wait -= dt;
            if (b.wait > 0) continue;
            b.heading = !day || Math.random() < 0.25;
            const path = b.heading ? this.paths.find(m.tile, b.home, this.sailCost) : this.voyage(m.tile);
            if (path) m.follow(path);
            else b.wait = 5;
        }
        this.boats = this.boats.filter((b) => !(b.heading && b.mover.tile === b.home));
    }

    private voyage(from: number): number[] | null {
        const goal = pick(this.deepWater);
        if (goal === undefined || this.far(from, goal) < 10 || this.far(from, goal) > 150) return null;
        return this.paths.find(from, goal, this.sailCost, 12000);
    }

    // Animals

    private updateAnimals(dt: number): void {
        const wanted = this.people.farmed ? Math.min(MAX.animals, Math.ceil(this.pasture.length / 45)) : 0;
        if (this.animals.length < wanted && this.every("animals", 1.5, dt)) {
            const i = pick(this.pasture)!;
            const x = (i % this.world.w) + 0.5;
            const y = ((i / this.world.w) | 0) + 0.5;
            this.animals.push({ x, y, tx: x, ty: y, sheep: Math.random() < 0.6, wait: between(0, 4), left: Math.random() < 0.5 });
        }
        for (const a of this.animals) {
            if (a.wait > 0) {
                a.wait -= dt;
                if (a.wait <= 0) {
                    const x = a.x + between(-5, 5);
                    const y = a.y + between(-4, 4);
                    // Every point on the way must be pasture, so nobody hops a fence.
                    const clear = [0.2, 0.4, 0.6, 0.8, 1].every((f) => this.grazing(a.x + (x - a.x) * f, a.y + (y - a.y) * f));
                    if (clear) {
                        a.tx = x;
                        a.ty = y;
                        a.left = x < a.x;
                    } else a.wait = between(0.3, 1.5);
                }
                continue;
            }
            const dx = a.tx - a.x;
            const dy = a.ty - a.y;
            const d = Math.hypot(dx, dy);
            const step = 1.3 * dt;
            if (d <= step) {
                a.wait = between(1.5, 9);
                continue;
            }
            const nx = a.x + (dx / d) * step;
            const ny = a.y + (dy / d) * step;
            if (!this.grazing(nx, ny)) {
                a.tx = a.x;
                a.ty = a.y;
                a.wait = 1;
            } else {
                a.x = nx;
                a.y = ny;
            }
        }
    }

    // Birds, smoke, weather

    private updateBirds(dt: number): void {
        const { w, h } = this.world;
        if (this.birds.length < MAX.birds - 8 && this.clock.darkness < 0.6 && this.weather < 0.5 && this.every("birds", 16, dt)) {
            const right = Math.random() < 0.5;
            const x = right ? -10 : w + 10;
            const y = between(0, h);
            const vx = (right ? 1 : -1) * between(6, 8.5);
            const vy = between(-2, 2);
            const n = 3 + Math.floor(Math.random() * 6);
            for (let k = 0; k < n; k++) {
                const row = Math.ceil(k / 2);
                const side = k % 2 ? 1 : -1;
                this.birds.push({ x: x - Math.sign(vx) * row * 2.4, y: y + side * row * 1.8, vx, vy, phase: Math.random() * 6 });
            }
        }
        for (const b of this.birds) {
            b.x += b.vx * dt;
            b.y += b.vy * dt;
        }
        this.birds = this.birds.filter((b) => b.x > -30 && b.x < w + 30 && b.y > -30 && b.y < h + 30);
    }

    private updateSmoke(dt: number): void {
        const cold = this.clock.season === 3 ? 1 : this.clock.season === 2 ? 0.5 : 0.12;
        const evening = this.clock.hour > 16 || this.clock.hour < 8 ? 1 : 0.4;
        const rate = this.layout.chimneys.length * 0.22 * cold * evening;
        if (Math.random() < Math.min(0.9, rate * dt)) {
            const s = pick(this.layout.chimneys)!;
            if (!this.people.uses(this.layout.buildingAt[s.cells[0]])) return;
            this.addPuff({ x: s.x, y: s.y, vx: this.wind.x + between(-0.3, 0.3), vy: this.wind.y * 0.6 - between(1.2, 1.9), age: 0, life: between(2, 3.5), size: 1, dust: false });
        }
    }

    private updateWeather(dt: number): void {
        this.weatherTimer -= dt;
        if (this.weatherTimer <= 0) {
            this.raining = !this.raining;
            const wet = [0.9, 0.6, 1.1, 1.3][this.clock.season];
            this.weatherTimer = this.raining ? between(25, 50) * wet : between(90, 220) / wet;
        }
        const target = this.raining ? 1 : 0;
        this.weather += Math.sign(target - this.weather) * Math.min(Math.abs(target - this.weather), dt / 6);
    }
}
