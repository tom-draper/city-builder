import type { Layout } from "../world/layout";
import { between, pick } from "../world/random";
import { T } from "../world/tiles";
import type { World } from "../world/world";
import { Clock } from "./clock";
import { Mover } from "./mover";
import { PathFinder, type StepCost } from "./path";
import { Plane } from "./planes";

export type Car = { mover: Mover; colour: number; van: boolean; speed: number; waited: number };
export type Walker = { mover: Mover; shirt: number; skin: number; speed: number; linger: number; home: number; out: boolean };
export type Boat = { mover: Mover; home: number; wait: number; heading: boolean };
export type Animal = { x: number; y: number; tx: number; ty: number; sheep: boolean; wait: number; left: boolean };
export type Bird = { x: number; y: number; vx: number; vy: number; phase: number };
export type Puff = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; dust: boolean };

const CAR_SPEED = 38;
const MAX = { cars: 90, walkers: 110, boats: 24, animals: 80, birds: 40, puffs: 260 };

export class Simulation {
    readonly clock = new Clock();
    cars: Car[] = [];
    walkers: Walker[] = [];
    boats: Boat[] = [];
    animals: Animal[] = [];
    birds: Bird[] = [];
    planes: Plane[] = [];
    puffs: Puff[] = [];
    /** Seconds of simulated time, for animation. */
    time = 0;
    /** Rain or snow strength, 0 to 1. */
    weather = 0;
    private raining = false;
    private weatherTimer = 70;
    private timers: Record<string, number> = {};
    private paths: PathFinder;
    private boatStarts: number[] = [];
    private deepWater: number[] = [];
    private pasture: number[] = [];
    private smokers: { x: number; y: number }[] = [];
    private readonly occupied = new Map<number, Car>();
    private readonly crossingNow = new Set<number>();

    constructor(private world: World, private layout: Layout) {
        this.paths = new PathFinder(world.w, world.h);
        this.worldChanged();
    }

    /** Call after the layout updates. Refreshes spawn points and clears anything left stranded. */
    worldChanged(): void {
        const { w, h, tiles } = this.world;
        this.boatStarts = [];
        this.deepWater = [];
        this.pasture = [];
        for (let i = 0; i < w * h; i++) {
            const x = i % w;
            const y = (i / w) | 0;
            if (tiles[i] === T.Water) {
                if (this.layout.depth[i] >= 2) this.deepWater.push(i);
                if (this.world.neighbourIs(x, y, T.Fishing)) this.boatStarts.push(i);
            } else if (tiles[i] === T.Grass && this.world.neighbourIs(x, y, T.Farm)) {
                this.pasture.push(i);
            }
        }
        this.smokers = this.layout.buildings
            .filter((b) => b.type === T.House && b.w * b.h > 1)
            .map((b) => ({ x: b.x * 8 + 4, y: b.y * 8 + 1 }));

        this.cars = this.cars.filter((c) => tiles[c.mover.tile] === T.Road);
        this.walkers = this.walkers.filter((p) => this.walkable(p.mover.tile));
        this.boats = this.boats.filter((b) => tiles[b.mover.tile] === T.Water);
        this.animals = this.animals.filter((a) => this.tileAt(a.x, a.y) === T.Grass);
        this.planes = this.planes.filter((p) => !p.grounded || this.tileAt(p.x, p.y) === T.Runway);
    }

    /** Removes everything alive, for when a different map is loaded. */
    reset(): void {
        this.cars = [];
        this.walkers = [];
        this.boats = [];
        this.animals = [];
        this.birds = [];
        this.planes = [];
        this.puffs = [];
    }

    update(dt: number): void {
        this.time += dt;
        this.clock.advance(dt);
        this.updateWeather(dt);
        this.updateCars(dt);
        this.updateWalkers(dt);
        this.updateBoats(dt);
        this.updateAnimals(dt);
        this.updatePlanes(dt);
        this.updateBirds(dt);
        this.updateSmoke(dt);
        this.growForest(dt);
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
        const x = (tile % this.world.w) * 8 + between(0, 8);
        const y = ((tile / this.world.w) | 0) * 8 + between(0, 8);
        this.addPuff({ x, y, vx: between(-9, 9), vy: between(-14, -3), age: 0, life: between(0.25, 0.5), size: 2, dust: true });
    }

    private addPuff(p: Puff): void {
        if (this.puffs.length < MAX.puffs) this.puffs.push(p);
    }

    /** True once every `seconds`, tracked per name. */
    private every(name: string, seconds: number, dt: number): boolean {
        const left = (this.timers[name] ?? seconds * Math.random()) - dt;
        this.timers[name] = left > 0 ? left : seconds;
        return left <= 0;
    }

    private tileAt(px: number, py: number): number {
        return this.world.at(Math.floor(px / 8), Math.floor(py / 8));
    }

    private far(a: number, b: number): number {
        const w = this.world.w;
        return Math.abs((a % w) - (b % w)) + Math.abs(((a / w) | 0) - ((b / w) | 0));
    }

    /** Runs ahead a little so a city that has just been opened is already busy. */
    warmUp(): void {
        const { hour, year } = this.clock;
        for (let k = 0; k < 250; k++) {
            this.update(0.1);
            this.updatePuffs(0.1);
            this.clock.hour = hour;
        }
        this.clock.year = year;
    }

    // Cars

    /** Roads cost more when driving in the oncoming lane, which keeps traffic on the left. */
    private readonly driveCost: StepCost = (to, _from, dx, dy) => {
        const { w, tiles } = this.world;
        if (tiles[to] !== T.Road) return Infinity;
        const x = to % w;
        const y = (to / w) | 0;
        const leftRoad = this.world.at(x + dy, y - dx) === T.Road;
        const rightRoad = this.world.at(x - dy, y + dx) === T.Road;
        return leftRoad && !rightRoad ? 4 : leftRoad ? 1.6 : 1;
    };

    private updateCars(dt: number): void {
        const stops = this.layout.carStops;
        const wanted = Math.min(MAX.cars, stops.length * 0.1) * this.clock.activity;
        if (this.cars.length < wanted && this.every("cars", 0.25, dt)) {
            const start = pick(stops)!;
            const goal = pick(stops)!;
            if (this.far(start, goal) > 10 && !this.occupied.has(start)) {
                const path = this.paths.find(start, goal, this.driveCost);
                if (path) {
                    this.cars.push({
                        mover: new Mover(path, this.world.w),
                        colour: Math.floor(Math.random() * 8),
                        van: Math.random() < 0.18,
                        speed: 0,
                        waited: 0,
                    });
                }
            }
        }

        this.occupied.clear();
        for (const car of this.cars) this.occupied.set(car.mover.tile, car);
        for (const car of this.cars) {
            const m = car.mover;
            const next = m.next;
            if (next === undefined) continue;
            if (this.world.tiles[next] !== T.Road) {
                const detour = this.paths.find(m.tile, m.path[m.path.length - 1], this.driveCost);
                if (detour) m.follow(detour);
                else m.follow([m.tile]);
                continue;
            }
            const ahead = this.occupied.get(next);
            const pedestrian = this.crossingNow.has(next) && !this.crossingNow.has(m.tile);
            // After a long wait cars squeeze past, so junctions can never lock up.
            const blocked = ((ahead !== undefined && ahead !== car) || pedestrian) && car.waited < 2.5;
            if (blocked && m.t < 0.15) {
                car.waited += dt;
                car.speed = 0;
                continue;
            }
            const after = m.path[m.step + 2];
            const turning = after !== undefined && after - next !== next - m.tile;
            const target = turning ? CAR_SPEED * 0.6 : CAR_SPEED;
            car.speed += (target - car.speed) * Math.min(1, dt * 4);
            m.advance(car.speed * dt);
            if (m.t > 0.5 && m.next !== undefined) {
                this.occupied.set(m.next, car);
                car.waited = 0;
            }
        }
        this.cars = this.cars.filter((c) => !c.mover.done);
    }

    // Walkers

    private walkable(i: number): boolean {
        const t = this.world.tiles[i];
        return t === T.Path || t === T.Grass || t === T.Sand || this.layout.crossing[i] > 0;
    }

    private readonly walkCost: StepCost = (to) => {
        if (!this.walkable(to)) return Infinity;
        const t = this.world.tiles[to];
        return t === T.Grass || t === T.Sand ? 2.6 : 1;
    };

    private updateWalkers(dt: number): void {
        const doors = this.layout.doors;
        const { clock } = this;
        const mood = clock.activity * (1 - this.weather * 0.7) * (clock.season === 3 ? 0.6 : 1);
        const wanted = Math.min(MAX.walkers, doors.length * 0.12) * mood;
        if (this.walkers.length < wanted && this.every("walkers", 0.2, dt)) {
            const start = pick(doors)!;
            const outing = Math.random() < 0.4;
            const goal = outing ? this.strollTarget(start) : pick(doors);
            const gap = goal === undefined ? 0 : this.far(start, goal);
            if (goal !== undefined && gap > 4 && gap < 55) {
                const path = this.paths.find(start, goal, this.walkCost, 2500);
                if (path) {
                    this.walkers.push({
                        mover: new Mover(path, this.world.w),
                        shirt: Math.floor(Math.random() * 8),
                        skin: Math.floor(Math.random() * 4),
                        speed: between(7, 11),
                        linger: outing ? between(8, 30) : 0,
                        home: start,
                        out: outing,
                    });
                }
            }
        }

        this.crossingNow.clear();
        for (const p of this.walkers) {
            const m = p.mover;
            if (m.done) {
                p.linger -= dt;
                if (p.linger <= 0 && p.out) {
                    p.out = false;
                    const back = this.paths.find(m.tile, p.home, this.walkCost, 4000);
                    if (back) m.follow(back);
                }
                continue;
            }
            if (!this.walkable(m.next!)) {
                m.follow([m.tile]);
                continue;
            }
            const onRoad = this.layout.crossing[m.tile] > 0 || this.layout.crossing[m.next!] > 0;
            m.advance(p.speed * (onRoad ? 1.8 : 1) * dt);
            if (onRoad) {
                this.crossingNow.add(m.tile);
                if (m.next !== undefined) this.crossingNow.add(m.next);
            }
        }
        this.walkers = this.walkers.filter((p) => !p.mover.done || p.linger > 0 || p.out);
    }

    /** Somewhere pleasant nearby: a beach, or grass next to trees, water or a path. */
    private strollTarget(from: number): number | undefined {
        const { w } = this.world;
        for (let tries = 0; tries < 14; tries++) {
            const x = (from % w) + Math.round(between(-24, 24));
            const y = ((from / w) | 0) + Math.round(between(-24, 24));
            const t = this.world.at(x, y);
            if (t === T.Sand && this.clock.season !== 3) return y * w + x;
            if (t !== T.Grass) continue;
            for (const nice of [T.Path, T.Water, T.Forest]) if (this.world.neighbourIs(x, y, nice)) return y * w + x;
        }
        return undefined;
    }

    // Boats

    private readonly sailCost: StepCost = (to) => {
        if (this.world.tiles[to] !== T.Water) return Infinity;
        return this.layout.depth[to] >= 2 ? 1 : 3;
    };

    private updateBoats(dt: number): void {
        const day = this.clock.hour > 5 && this.clock.hour < 19;
        const wanted = Math.min(MAX.boats, Math.ceil(this.boatStarts.length / 4));
        if (day && this.boatStarts.length > 0 && this.boats.length < wanted && this.every("boats", 3, dt)) {
            const start = pick(this.boatStarts)!;
            const path = this.voyage(start);
            if (path) this.boats.push({ mover: new Mover(path, this.world.w), home: start, wait: 0, heading: false });
        }
        for (const b of this.boats) {
            const m = b.mover;
            if (!m.done) {
                if (this.world.tiles[m.next!] !== T.Water) m.follow([m.tile]);
                else m.advance(9 * dt);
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
        if (goal === undefined || this.far(from, goal) < 4 || this.far(from, goal) > 60) return null;
        return this.paths.find(from, goal, this.sailCost, 6000);
    }

    // Animals

    private updateAnimals(dt: number): void {
        const wanted = Math.min(MAX.animals, Math.ceil(this.pasture.length * 0.5));
        if (this.animals.length < wanted && this.every("animals", 1.5, dt)) {
            const i = pick(this.pasture)!;
            const x = (i % this.world.w) * 8 + between(2, 6);
            const y = ((i / this.world.w) | 0) * 8 + between(2, 6);
            this.animals.push({ x, y, tx: x, ty: y, sheep: Math.random() < 0.6, wait: between(0, 4), left: Math.random() < 0.5 });
        }
        for (const a of this.animals) {
            if (a.wait > 0) {
                a.wait -= dt;
                if (a.wait <= 0) {
                    const x = a.x + between(-14, 14);
                    const y = a.y + between(-10, 10);
                    // Both the target and the half-way point must be grass, so nobody hops a fence.
                    const clear = [0.33, 0.66, 1].every((f) => this.tileAt(a.x + (x - a.x) * f, a.y + (y - a.y) * f) === T.Grass);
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
            const step = 4.5 * dt;
            if (d <= step) {
                a.wait = between(1.5, 9);
                continue;
            }
            const nx = a.x + (dx / d) * step;
            const ny = a.y + (dy / d) * step;
            if (this.tileAt(nx, ny) !== T.Grass) {
                a.tx = a.x;
                a.ty = a.y;
                a.wait = 1;
            } else {
                a.x = nx;
                a.y = ny;
            }
        }
    }

    // Planes, birds, smoke, weather

    private updatePlanes(dt: number): void {
        if (this.layout.strips.length > 0 && this.every("planes", 14, dt)) {
            const strip = pick(this.layout.strips)!;
            const busy = this.planes.some((p) => p.strip.x === strip.x && p.strip.y === strip.y);
            if (!busy && (this.clock.darkness < 1 || Math.random() < 0.3)) this.planes.push(new Plane(strip, Math.random() < 0.5));
        }
        for (const p of this.planes) p.update(dt);
        this.planes = this.planes.filter((p) => !p.done);
    }

    private updateBirds(dt: number): void {
        const w = this.world.w * 8;
        const h = this.world.h * 8;
        if (this.birds.length < MAX.birds - 8 && this.clock.darkness < 0.6 && this.weather < 0.5 && this.every("birds", 16, dt)) {
            const right = Math.random() < 0.5;
            const x = right ? -20 : w + 20;
            const y = between(0, h);
            const vx = (right ? 1 : -1) * between(24, 34);
            const vy = between(-9, 9);
            const n = 3 + Math.floor(Math.random() * 6);
            for (let k = 0; k < n; k++) {
                const row = Math.ceil(k / 2);
                const side = k % 2 ? 1 : -1;
                this.birds.push({ x: x - Math.sign(vx) * row * 7, y: y + side * row * 5, vx, vy, phase: Math.random() * 6 });
            }
        }
        for (const b of this.birds) {
            b.x += b.vx * dt;
            b.y += b.vy * dt;
        }
        this.birds = this.birds.filter((b) => b.x > -80 && b.x < w + 80 && b.y > -80 && b.y < h + 80);
    }

    private updateSmoke(dt: number): void {
        const cold = this.clock.season === 3 ? 1 : this.clock.season === 2 ? 0.5 : 0.12;
        const evening = this.clock.hour > 16 || this.clock.hour < 8 ? 1 : 0.4;
        const rate = this.smokers.length * 0.22 * cold * evening;
        if (Math.random() < Math.min(0.9, rate * dt)) {
            const s = pick(this.smokers)!;
            this.addPuff({ x: s.x, y: s.y, vx: between(2, 5), vy: between(-7, -4), age: 0, life: between(2, 3.5), size: 2, dust: false });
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

    /** Now and then, one tile of grass beside a forest becomes forest. */
    private growForest(dt: number): void {
        if (this.clock.season === 3 || !this.every("forest", 45, dt)) return;
        const { w, h, tiles } = this.world;
        const edge: number[] = [];
        for (let i = 0; i < w * h; i++) {
            if (tiles[i] === T.Grass && this.world.neighbourIs(i % w, (i / w) | 0, T.Forest)) edge.push(i);
        }
        const i = pick(edge);
        if (i !== undefined) this.world.setIndex(i, T.Forest);
    }
}

