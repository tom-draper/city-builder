import type { Building } from "../world/layout";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
import type { Resident } from "./people";
import type { Simulation } from "./simulation";

export type Cat = {
    /** The house it lives in, by key. */
    home: number;
    x: number;
    y: number;
    tx: number;
    ty: number;
    wait: number;
    left: boolean;
    indoors: boolean;
    coat: number;
};

/** People before anybody gets a dog, walks somewhere pretty before they want one, and people to each dog. */
export const DOG_TOWN = 25;
export const WALKS = 3;
const PER_DOG = 12;
/** Greenery round the front door that makes a garden, and how near it has to be. */
export const GARDEN = 12;
const YARD = 5;
const MAX_CATS = 12;
/** How far a cat strays from its door. */
const PATCH = 9;

/** Dogs, for people with somewhere nice to walk, and cats, for houses with a garden. */
export class Pets {
    cats: Cat[] = [];

    constructor(private sim: Simulation) {}

    get dogs(): number {
        return this.sim.people.residents.reduce((n, r) => n + (r.dog ? 1 : 0), 0);
    }

    reset(): void {
        this.cats = [];
    }

    worldChanged(): void {
        this.cats = this.cats.filter((c) => {
            const b = this.sim.layout.building(c.home);
            if (!b || this.garden(b) < GARDEN) return false;
            if (!c.indoors && !this.open(c.x, c.y)) c.indoors = true;
            return true;
        });
    }

    /** Trees, flowers and hedge near the front door of a house. */
    garden(b: Building): number {
        const { world } = this.sim;
        if (b.kind !== "home" || b.doors.length === 0) return 0;
        const { x, y } = this.door(b);
        let n = 0;
        for (let dy = -YARD; dy <= YARD; dy++) {
            for (let dx = -YARD; dx <= YARD; dx++) {
                const t = world.at(Math.floor(x) + dx, Math.floor(y) + dy);
                if (t === M.Flower || t === M.Tree || t === M.Hedge) n++;
            }
        }
        return n;
    }

    /** Gives a city that has just been opened the pets it would have by now, or the ones it was saved with. */
    stock(saved?: Record<string, number>): void {
        const { people } = this.sim;
        const adults = people.residents.filter((r) => !r.child);
        const dogs = Math.min(saved ? saved.dog ?? 0 : this.kennel, adults.length);
        for (let k = this.dogs; k < dogs; k++) {
            const r = pick(adults.filter((a) => !a.dog));
            if (r) r.dog = true;
        }
        const cats = saved ? saved.cat ?? 0 : MAX_CATS;
        while (this.cats.length < cats && this.adopt());
    }

    update(dt: number): void {
        const { sim } = this;
        if (sim.every("cats", 25, dt) && Math.random() < 0.6 && this.adopt()) sim.announce("A cat has moved in with somebody.");
        if (sim.every("dogs", 12, dt) && this.dogs < this.kennel) {
            const r = pick(sim.people.residents.filter((p) => !p.child && !p.dog && p.walks >= WALKS));
            if (r) {
                r.dog = true;
                sim.announce("Somebody has got a dog to walk.");
            }
        }
        if (sim.every("chase", 0.5, dt)) {
            for (const p of sim.walkers) {
                if (!this.walked(p.who)) continue;
                const { x, y } = p.mover;
                sim.wildlife.startle(x, y, 4);
                sim.wilds.startle(x, y, 9);
                // Cats do not wait to be introduced.
                for (const c of this.cats) if (Math.hypot(c.x - x, c.y - y) < 4) this.goIn(c);
            }
        }
        for (const c of this.cats) this.roam(c, dt);
    }

    /** Whether somebody has their dog with them. */
    walked(r: Resident): boolean {
        return r.dog && r.errand === "stroll";
    }

    /** What stands between somebody out for a walk and a dog, for the readout. */
    wish(r: Resident): string {
        if (r.child || r.dog) return "";
        if (this.sim.people.count < DOG_TOWN) return `. Would like a dog once ${DOG_TOWN} people live here`;
        if (r.walks < WALKS) return `. ${WALKS - r.walks} more ${WALKS - r.walks === 1 ? "walk" : "walks"} like this and they may want a dog`;
        return this.dogs < this.kennel ? ". Looking for a dog" : ". Would like a dog when the town grows";
    }

    /** How many dogs a town this size keeps. */
    get kennel(): number {
        const { count } = this.sim.people;
        return count < DOG_TOWN ? 0 : Math.floor(count / PER_DOG);
    }

    private adopt(): boolean {
        const { layout, people } = this.sim;
        if (this.cats.length >= MAX_CATS) return false;
        const b = pick(layout.buildings.filter((h, k) => people.living[k] > 0 && !this.cats.some((c) => c.home === h.key) && this.garden(h) >= GARDEN));
        if (!b) return false;
        const { x, y } = this.door(b);
        this.cats.push({ home: b.key, x, y, tx: x, ty: y, wait: between(2, 20), left: Math.random() < 0.5, indoors: true, coat: Math.floor(Math.random() * 4) });
        return true;
    }

    private door(b: Building): { x: number; y: number } {
        const { w } = this.sim.world;
        const door = b.doors[b.doors.length >> 1];
        return { x: (door % w) + 0.5, y: ((door / w) | 0) + 0.5 };
    }

    private open(x: number, y: number): boolean {
        const t = this.sim.world.at(Math.floor(x), Math.floor(y));
        return t === M.Grass || t === M.Flower || t === M.Path || t === M.Soil || t === M.Door;
    }

    private goIn(c: Cat): void {
        Object.assign(c, { indoors: true, wait: between(8, 25) });
    }

    /** Out in the garden for most of the day and half the night, but never in the wet. */
    private roam(c: Cat, dt: number): void {
        const { sim } = this;
        c.wait -= dt;
        const wet = sim.weather > 0.3;
        if (c.indoors) {
            const b = sim.layout.building(c.home);
            if (c.wait > 0 || wet || !b) return;
            const { x, y } = this.door(b);
            Object.assign(c, { x, y, tx: x, ty: y, indoors: false, wait: 0 });
        }
        if (wet) return this.goIn(c);
        const [dx, dy] = [c.tx - c.x, c.ty - c.y];
        const d = Math.hypot(dx, dy);
        const step = 1.6 * dt;
        if (d > step) {
            c.x += (dx / d) * step;
            c.y += (dy / d) * step;
            if (Math.abs(dx) > 0.2) c.left = dx < 0;
            return;
        }
        if (c.wait > 0) return;
        const b = sim.layout.building(c.home);
        if (!b) return;
        const door = this.door(b);
        const [x, y] = [c.x + between(-4, 4), c.y + between(-3, 3)];
        const clear = [0.25, 0.5, 0.75, 1].every((f) => this.open(c.x + (x - c.x) * f, c.y + (y - c.y) * f));
        if (clear && Math.hypot(x - door.x, y - door.y) < PATCH) {
            // A cat spends most of its time sitting.
            Object.assign(c, { tx: x, ty: y, wait: between(6, 22) });
            sim.wildlife.startle(x, y, 2);
        } else c.wait = 0.3;
    }
}
