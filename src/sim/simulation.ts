import { Habitat } from "../world/habitat";
import type { Building, Layout } from "../world/layout";
import { between, pick } from "../world/random";
import type { World } from "../world/world";
import { Harbour, type Boat } from "./boats";
import { Clock } from "./clock";
import { PathFinder } from "./path";
import { Pets } from "./pets";
import { People, type Resident, type Walker } from "./people";
import { Airways, type Plane } from "./planes";
import { Traffic, type Vehicle } from "./traffic";
import { Wildlife, type Animal, type Bird } from "./wildlife";
import { Wilds } from "./wilds";

export type Puff = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; dust: boolean };

const MAX_PUFFS = 260;

export class Simulation {
    readonly clock = new Clock();
    readonly people: People;
    readonly traffic: Traffic;
    readonly airways: Airways;
    readonly harbour: Harbour;
    readonly habitat: Habitat;
    readonly wildlife: Wildlife;
    readonly wilds: Wilds;
    readonly pets = new Pets(this);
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

    constructor(readonly world: World, readonly layout: Layout) {
        this.people = new People(this);
        this.traffic = new Traffic(this);
        this.airways = new Airways(this);
        this.harbour = new Harbour(this);
        this.habitat = new Habitat(world, layout);
        this.wildlife = new Wildlife(this, this.habitat);
        this.wilds = new Wilds(this, this.habitat);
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

    get boats(): Boat[] {
        return this.harbour.boats;
    }

    get animals(): Animal[] {
        return this.wildlife.animals;
    }

    get birds(): Bird[] {
        return this.wildlife.birds;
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
    boatFor(who: Resident): number | null {
        return this.harbour.book(who);
    }

    castOff(who: Resident): boolean {
        return this.harbour.board(who);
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
        this.traffic.worldChanged();
        this.people.worldChanged();
        this.airways.worldChanged();
        this.harbour.worldChanged();
        this.habitat.update();
        this.wildlife.worldChanged();
        this.wilds.worldChanged();
        this.pets.worldChanged();
    }

    /** Removes everything alive, for when a different map is loaded. */
    reset(): void {
        this.people.reset();
        this.traffic.reset();
        this.traffic.worldChanged();
        this.harbour.reset();
        this.wildlife.reset();
        this.wilds.reset();
        this.pets.reset();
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
        this.harbour.update(dt);
        this.airways.update(dt);
        this.wildlife.update(dt);
        this.wilds.update(dt);
        this.pets.update(dt);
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
        this.wildlife.startle(x, y, 9);
        this.wilds.startle(x, y, 14);
        this.addPuff({ x, y, vx: between(-3, 3), vy: between(-4, -1), age: 0, life: between(0.25, 0.5), size: 1, dust: true });
    }

    private addPuff(p: Puff): void {
        if (this.puffs.length < MAX_PUFFS) this.puffs.push(p);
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

    readonly far = (a: number, b: number): number => {
        const w = this.world.w;
        return Math.abs((a % w) - (b % w)) + Math.abs(((a / w) | 0) - ((b / w) | 0));
    };

    /** Animals know before people do. */
    get rainSoon(): boolean {
        return this.raining || this.weatherTimer < 15;
    }

    /** How many of each wild thing live here, to be saved with the city. */
    get wild(): Record<string, number> {
        const out: Record<string, number> = { herd: this.animals.length, dog: this.pets.dogs, cat: this.pets.cats.length };
        for (const a of this.wilds.animals) if (a.going === null) out[a.kind] = (out[a.kind] ?? 0) + 1;
        for (const b of this.birds) if (b.kind !== "goose") out[b.kind] = (out[b.kind] ?? 0) + 1;
        return out;
    }

    /** Runs ahead a little so a city that has just been opened is already busy. */
    warmUp(wild?: Record<string, number>): void {
        const { hour, year } = this.clock;
        this.wildlife.stock(wild);
        this.wilds.stock(wild);
        this.pets.stock(wild);
        for (let k = 0; k < 250; k++) {
            this.update(0.1);
            this.updatePuffs(0.1);
            this.clock.hour = hour;
        }
        this.clock.year = year;
        this.news = [];
    }

    // Smoke, weather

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
