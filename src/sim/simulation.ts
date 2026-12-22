import { isRoad, type Layout } from "../world/layout";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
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

const CAR_SPEED = 11;
const MAX = { cars: 110, walkers: 140, boats: 24, animals: 80, birds: 40, puffs: 260 };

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
    private doors: number[] = [];
    private stops: number[] = [];
    private boatStarts: number[] = [];
    private deepWater: number[] = [];
    private pasture: number[] = [];
    private readonly occupied = new Map<number, Car>();
    private readonly crossingNow = new Set<number>();

    constructor(private world: World, private layout: Layout) {
        this.paths = new PathFinder(world.w, world.h);
        this.worldChanged();
    }

    /** Call after the layout updates. Refreshes spawn points and clears anything left stranded. */
    worldChanged(): void {
        const { tiles } = this.world;
        this.doors = this.layout.buildings.flatMap((b) => b.doors);
        this.stops = [...this.layout.gateways, ...this.doors.map((d) => this.layout.roadside[d]).filter((r) => r >= 0)];
        this.boatStarts = this.layout.jetties.flatMap((j) => j.moorings);
        this.deepWater = [];
        this.pasture = [];
        for (let i = 0; i < tiles.length; i++) {
            if (this.layout.depth[i] >= 2) this.deepWater.push(i);
            if (this.layout.pasture[i]) this.pasture.push(i);
        }

        this.cars = this.cars.filter((c) => isRoad(tiles[c.mover.tile]));
        this.walkers = this.walkers.filter((p) => this.walkable(p.mover.tile));
        this.boats = this.boats.filter((b) => tiles[b.mover.tile] === M.Water);
        this.animals = this.animals.filter((a) => this.grazing(a.x, a.y));
        this.planes = this.planes.filter((p) => !p.grounded || this.world.at(Math.floor(p.x), Math.floor(p.y)) === M.Runway);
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

    /** True once every `seconds`, tracked per name. */
    private every(name: string, seconds: number, dt: number): boolean {
        const left = (this.timers[name] ?? seconds * Math.random()) - dt;
        this.timers[name] = left > 0 ? left : seconds;
        return left <= 0;
    }

    private grazing(x: number, y: number): boolean {
        return this.world.inside(x, y) && this.layout.pasture[Math.floor(y) * this.world.w + Math.floor(x)] > 0;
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

    /** The oncoming side of the road costs more, which keeps traffic on the left at any width. */
    private readonly driveCost: StepCost = (to, _from, dx, dy) => {
        if (!isRoad(this.world.tiles[to])) return Infinity;
        const { runs } = this.layout;
        const [left, right] = dx > 0 ? [3, 1] : dx < 0 ? [1, 3] : dy > 0 ? [0, 2] : [2, 0];
        const l = runs[left][to];
        const r = runs[right][to];
        return l < r ? 1 : l === r ? 1.7 : 3.4;
    };

    private updateCars(dt: number): void {
        const { stops } = this;
        const wanted = Math.min(MAX.cars, stops.length * 0.55) * this.clock.activity;
        if (this.cars.length < wanted && this.every("cars", 0.25, dt)) {
            const start = pick(stops)!;
            const goal = pick(stops)!;
            if (this.far(start, goal) > 24 && !this.occupied.has(start)) {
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
        for (const car of this.cars) {
            const m = car.mover;
            this.occupied.set(m.tile, car);
            if (m.step > 0) this.occupied.set(m.path[m.step - 1], car);
        }
        for (const car of this.cars) {
            const m = car.mover;
            const next = m.next;
            if (next === undefined) continue;
            if (!isRoad(this.world.tiles[next])) {
                const detour = this.paths.find(m.tile, m.path[m.path.length - 1], this.driveCost);
                if (detour) m.follow(detour);
                else m.follow([m.tile]);
                continue;
            }
            const after = m.path[m.step + 2];
            const taken = (i: number) => (this.occupied.get(i) ?? car) !== car;
            const pedestrian = this.layout.isCrossing(next) && !this.layout.isCrossing(m.tile) && this.crossingAhead(m);
            // After a long wait cars squeeze past, so junctions can never lock up.
            const blocked = (taken(next) || (after !== undefined && taken(after)) || pedestrian) && car.waited < 2.5;
            if (blocked && m.t < 0.15) {
                car.waited += dt;
                car.speed = 0;
                continue;
            }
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

    /** Whether anyone is on the stretch of crossing a car is about to drive over. */
    private crossingAhead(m: Mover): boolean {
        for (let k = m.step + 1; k < m.path.length && this.layout.isCrossing(m.path[k]); k++) {
            if (this.crossingNow.has(m.path[k])) return true;
        }
        return false;
    }

    // Walkers

    private walkable(i: number): boolean {
        const t = this.world.tiles[i];
        return t === M.Path || t === M.Crossing || t === M.Door || (t <= M.Soil && t !== M.Tree && t !== M.Water);
    }

    private readonly walkCost: StepCost = (to) => {
        if (!this.walkable(to)) return Infinity;
        const t = this.world.tiles[to];
        return t === M.Flower ? 5 : t <= M.Soil ? 2.6 : 1;
    };

    private updateWalkers(dt: number): void {
        const { clock, doors } = this;
        const mood = clock.activity * (1 - this.weather * 0.7) * (clock.season === 3 ? 0.6 : 1);
        const wanted = Math.min(MAX.walkers, doors.length * 0.45) * mood;
        if (this.walkers.length < wanted && this.every("walkers", 0.2, dt)) {
            const start = pick(doors)!;
            const outing = Math.random() < 0.4;
            const goal = outing ? this.strollTarget(start) : pick(doors);
            const gap = goal === undefined ? 0 : this.far(start, goal);
            if (goal !== undefined && gap > 8 && gap < 130) {
                const path = this.paths.find(start, goal, this.walkCost, 6000);
                if (path) {
                    this.walkers.push({
                        mover: new Mover(path, this.world.w),
                        shirt: Math.floor(Math.random() * 8),
                        skin: Math.floor(Math.random() * 4),
                        speed: between(2, 3),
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
                    const back = this.paths.find(m.tile, p.home, this.walkCost, 9000);
                    if (back) m.follow(back);
                }
                continue;
            }
            if (!this.walkable(m.next!)) {
                m.follow([m.tile]);
                continue;
            }
            const onRoad = this.layout.isCrossing(m.tile) || this.layout.isCrossing(m.next!);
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
            const x = (from % w) + Math.round(between(-40, 40));
            const y = ((from / w) | 0) + Math.round(between(-40, 40));
            const t = this.world.at(x, y);
            if (t === M.Sand && this.clock.season !== 3) return y * w + x;
            if (t !== M.Grass) continue;
            for (const nice of [M.Path, M.Water, M.Tree]) if (this.world.neighbourIs(x, y, nice)) return y * w + x;
        }
        return undefined;
    }

    // Boats

    private readonly sailCost: StepCost = (to) => {
        if (this.world.tiles[to] !== M.Water) return Infinity;
        return this.layout.depth[to] >= 2 ? 1 : 3;
    };

    private updateBoats(dt: number): void {
        const day = this.clock.hour > 5 && this.clock.hour < 19;
        const wanted = Math.min(MAX.boats, Math.ceil(this.boatStarts.length / 12));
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
        const wanted = Math.min(MAX.animals, Math.ceil(this.pasture.length / 45));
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
            this.addPuff({ x: s.x, y: s.y, vx: between(0.6, 1.4), vy: between(-2, -1.2), age: 0, life: between(2, 3.5), size: 1, dust: false });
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
