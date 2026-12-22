import { M } from "../world/materials";
import { between, pick } from "../world/random";
import type { StepCost } from "./path";
import type { Resident } from "./people";
import type { Simulation } from "./simulation";

export type BoatKind = "rowing" | "sail" | "motor" | "fishing" | "ferry" | "cargo" | "liner";

type Craft = {
    name: string;
    /** Cells a second flat out. */
    speed: number;
    /** Radians a second. */
    turn: number;
    /** Half the length, in cells. */
    half: number;
    /** Nearest and furthest it goes in one leg. */
    range: [number, number];
    /** The bigger boat has right of way. */
    rank: number;
};

export const BOATS: Record<BoatKind, Craft> = {
    rowing: { name: "Rowing boat", speed: 1.3, turn: 1.6, half: 2, range: [5, 32], rank: 0 },
    sail: { name: "Sailing boat", speed: 3, turn: 1.3, half: 3, range: [25, 130], rank: 1 },
    motor: { name: "Motor boat", speed: 5.5, turn: 1.7, half: 3, range: [25, 130], rank: 1 },
    fishing: { name: "Fishing boat", speed: 2.6, turn: 0.9, half: 3, range: [30, 130], rank: 2 },
    ferry: { name: "Ferry", speed: 3.2, turn: 0.6, half: 5, range: [0, 0], rank: 3 },
    cargo: { name: "Cargo ship", speed: 2.6, turn: 0.18, half: 10, range: [0, 0], rank: 4 },
    liner: { name: "Cruise ship", speed: 3, turn: 0.18, half: 10, range: [0, 0], rank: 4 },
};

export const FISHING_TOWN = 40;
export const FERRY_TOWN = 90;
export const SHIP_TOWN = 150;
/** How far ships keep from a berth. */
const BERTH_ROOM = 9;
export const LINER_TOWN = 250;
/** People it takes to keep each further boat. */
const PER_BOAT = 9;
const MOST = 18;

type Point = { x: number; y: number };

/** A place to tie up alongside a jetty, and the cell of the jetty to step off onto. */
export type Berth = Point & { landing: number; angle: number; waters: number; ferry: boolean; kind: BoatKind };

export type Boat = Point & {
    kind: BoatKind;
    livery: number;
    angle: number;
    speed: number;
    stage: "moored" | "sailing" | "stopped";
    /** Where it ties up. Ships only pass through. */
    berth: Berth | null;
    route: Point[];
    homeward: boolean;
    /** Places still to visit before heading home. */
    stops: number;
    wait: number;
    crew: Resident | null;
    booked: { who: Resident; until: number } | null;
    aboard: Resident[];
    done: boolean;
};

const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Everything afloat: who owns a boat, who takes one out, and how they keep out of each other's way. */
export class Harbour {
    boats: Boat[] = [];
    berths: Berth[] = [];
    private deep: number[] = [];
    private rim: number[] = [];
    /** Water depth as ships see it. */
    private fairway = new Uint8Array(0);

    constructor(private sim: Simulation) {}

    reset(): void {
        this.boats = [];
    }

    // Reading the water

    worldChanged(): void {
        const { layout, world } = this.sim;
        const { w, h } = world;
        this.deep = [];
        this.rim = [];
        for (let i = 0; i < layout.depth.length; i++) {
            if (layout.depth[i] < 2) continue;
            this.deep.push(i);
            const [x, y] = [i % w, (i / w) | 0];
            const ocean = layout.depth[i] >= 7 && layout.waters[layout.watersAt[i]].cells >= 3000;
            if (ocean && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) this.rim.push(i);
        }
        this.findBerths();
        // Ships stand well clear of the jetties, so to them the water there is shallow.
        this.fairway = layout.depth.slice();
        for (const berth of this.berths) {
            const [cx, cy] = [Math.floor(berth.x), Math.floor(berth.y)];
            for (let y = Math.max(0, cy - BERTH_ROOM); y <= Math.min(h - 1, cy + BERTH_ROOM); y++) {
                for (let x = Math.max(0, cx - BERTH_ROOM); x <= Math.min(w - 1, cx + BERTH_ROOM); x++) this.fairway[y * w + x] = Math.min(this.fairway[y * w + x], 3);
            }
        }

        const taken = new Set<Berth>();
        for (const b of this.boats) {
            if (this.outside(b) ? this.rim.length === 0 : !this.afloat(b.x, b.y)) this.sink(b);
            if (b.done || !b.berth) continue;
            const old = b.berth;
            const near = this.berths.filter((n) => !taken.has(n) && n.ferry === old.ferry && Math.hypot(n.x - old.x, n.y - old.y) < 4);
            const next = near.sort((p, q) => Math.hypot(p.x - old.x, p.y - old.y) - Math.hypot(q.x - old.x, q.y - old.y))[0];
            if (!next) this.sink(b);
            else {
                b.berth = next;
                taken.add(next);
                if (b.stage === "moored") Object.assign(b, { x: next.x, y: next.y });
            }
        }
        this.boats = this.boats.filter((b) => !b.done);
        for (const b of [...this.boats]) {
            if (b.stage !== "sailing" || b.route.length === 0) continue;
            const legs = [{ x: b.x, y: b.y }, ...b.route];
            if (legs.every((p, k) => k === 0 || this.clear(legs[k - 1], p, 1))) continue;
            const goal = b.route[b.route.length - 1];
            if (!b.berth) this.sink(b);
            else if (!this.sail(b, this.cellOf(goal))) this.stop(b, 3);
        }
        this.boats = this.boats.filter((b) => !b.done);
    }

    private cellOf(p: Point): number {
        return Math.floor(p.y) * this.sim.world.w + Math.floor(p.x);
    }

    private outside(p: Point): boolean {
        return !this.sim.world.inside(Math.floor(p.x), Math.floor(p.y));
    }

    private afloat(x: number, y: number): boolean {
        return this.sim.world.at(Math.floor(x), Math.floor(y)) === M.Water;
    }

    /** Whether a straight line stays on water at least this deep. The map's edge counts as deep. */
    private clear(a: Point, b: Point, depth: number, chart = this.sim.layout.depth): boolean {
        const { world } = this.sim;
        const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
        for (let k = 0; k <= n; k++) {
            const x = Math.floor(a.x + ((b.x - a.x) * k) / (n || 1));
            const y = Math.floor(a.y + ((b.y - a.y) * k) / (n || 1));
            if (world.inside(x, y) && chart[y * world.w + x] < depth) return false;
        }
        return true;
    }

    /** Boats lie alongside, so a berth needs room for one with its length along the jetty. */
    private findBerths(): void {
        const { layout, world } = this.sim;
        const { w } = world;
        this.berths = [];
        layout.jetties.forEach((jetty) => {
            const water = layout.waters[jetty.waters];
            const big = water.cells >= 500 && water.depth >= 5;
            const others = layout.jetties.some((o) => o !== jetty && o.waters === jetty.waters && o.cells.length >= 12 && this.sim.far(o.cells[0], jetty.cells[0]) >= 25);
            const mine: Berth[] = [];
            const fit = (half: number, out: number, ferry: boolean, most: number) => {
                const spots = [...jetty.moorings].sort((a, b) => (ferry ? layout.depth[b] - layout.depth[a] : 0) || b - a);
                for (const m of spots) {
                    if (mine.filter((b) => b.ferry === ferry).length >= most) return;
                    const [mx, my] = [m % w, (m / w) | 0];
                    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                        if (world.at(mx - dx, my - dy) !== M.Jetty) continue;
                        const [x, y] = [mx + dx * out, my + dy * out];
                        const along = Array.from({ length: half * 2 + 1 }, (_, k) => k - half);
                        if (!along.every((k) => this.afloat(x + dy * k, y + dx * k) && this.afloat(mx + dy * k, my + dx * k))) continue;
                        const room = (b: Berth) => Math.max(Math.abs(b.x - x - 0.5), Math.abs(b.y - y - 0.5)) > (b.ferry ? 5 : 2) + half + 0.5;
                        if (!mine.every(room)) continue;
                        // Small boats on small water. Anywhere bigger gets a mixture.
                        const kinds: BoatKind[] = ["fishing", "sail", "motor", "rowing", "sail", "fishing"];
                        const kind = ferry ? "ferry" : big ? kinds[(this.berths.length + mine.length) % kinds.length] : "rowing";
                        mine.push({ x: x + 0.5, y: y + 0.5, landing: (my - dy) * w + mx - dx, angle: dx === 0 ? 0 : Math.PI / 2, waters: jetty.waters, ferry, kind });
                        break;
                    }
                }
            };
            if (big && others && jetty.cells.length >= 12) fit(5, 2, true, 1);
            fit(big ? 2 : 1, 1, false, 6);
            this.berths.push(...mine);
        });
    }

    /** The two landings a ferry runs between, if there are two on the same water. */
    private crossing(from: Berth): Berth | null {
        const others = this.berths.filter((b) => b.ferry && b !== from && b.waters === from.waters);
        return others.sort((a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y))[0] ?? null;
    }

    // Who goes out

    /** Somewhere to walk to for a trip on the water, in a boat of their own or on the ferry. */
    book(who: Resident): number | null {
        const { sim } = this;
        const { hour, season } = sim.clock;
        if (who.at < 0) return null;
        const near = (b: Berth | null) => b !== null && sim.far(b.landing, who.at) < 110;
        const ferry = this.boats.find((b) => b.kind === "ferry");
        const quay = ferry?.berth && hour > 7 && hour < 20 && [ferry.berth, this.crossing(ferry.berth)].find(near);
        if (quay && Math.random() < 0.35) return quay.landing;
        if (this.goodOut() && hour > 7 && season !== 3) {
            const boat = this.boats.find((b) => b.stage === "moored" && b.kind !== "ferry" && b.kind !== "fishing" && !b.crew && !b.booked && b.wait <= 0 && near(b.berth));
            if (boat) {
                boat.booked = { who, until: sim.time + 200 };
                return boat.berth!.landing;
            }
        }
        return quay ? quay.landing : null;
    }

    /** Called when somebody who booked reaches the jetty. */
    board(who: Resident): boolean {
        const { sim } = this;
        const boat = this.boats.find((b) => b.booked?.who === who && b.stage === "moored");
        if (boat) {
            boat.booked = null;
            boat.crew = who;
            boat.stops = 1 + Math.floor(Math.random() * 3);
            boat.wait = 2;
            sim.people.board(who);
            return true;
        }
        if (!this.berths.some((b) => b.ferry && b.landing === who.at)) return false;
        // They stand on the jetty until the ferry comes, or they give up on it.
        who.until = sim.time + 80;
        return true;
    }

    private goodOut(): boolean {
        const { clock, weather } = this.sim;
        return weather < 0.35 && clock.hour > 6 && clock.hour < 18.5;
    }

    private launch(kind: BoatKind, at: Point & { angle: number }, berth: Berth | null): Boat {
        const boat: Boat = {
            x: at.x, y: at.y, angle: at.angle, kind, berth, livery: Math.floor(Math.random() * 5), speed: 0, stage: "moored", route: [],
            homeward: false, stops: 0, wait: between(2, 15), crew: null, booked: null, aboard: [], done: false,
        };
        this.boats.push(boat);
        return boat;
    }

    /** Boats turn up at the jetties one by one as the town grows. */
    private grow(dt: number): void {
        const { sim } = this;
        const { count } = sim.people;
        if (!sim.every("boats", 4, dt)) return;
        const owned = this.boats.filter((b) => b.berth && b.kind !== "ferry").length;
        if (owned < Math.min(MOST, Math.floor(count / PER_BOAT))) {
            const free = this.berths.filter((b) => !b.ferry && (b.kind !== "fishing" || count >= FISHING_TOWN) && !this.boats.some((o) => o.berth === b));
            const berth = pick(free);
            if (berth) {
                this.launch(berth.kind, berth, berth);
                if (berth.kind === "fishing") sim.announce("A fishing boat works from the jetty now");
            }
        }
        if (count >= FERRY_TOWN) {
            for (const berth of this.berths) {
                if (!berth.ferry || !this.crossing(berth) || this.boats.some((b) => b.kind === "ferry" && b.berth!.waters === berth.waters)) continue;
                this.launch("ferry", berth, berth);
                sim.announce("A ferry runs between the jetties now");
            }
        }
        if (count >= SHIP_TOWN && this.rim.length > 0 && !this.boats.some((b) => !b.berth) && sim.every("ships", 60, 4)) this.passShip();
    }

    /** Sends a ship across the open water, from off the map to off the map. */
    private passShip(): void {
        const { sim } = this;
        const { w, h } = sim.world;
        for (let tries = 0; tries < 30; tries++) {
            const [a, b] = [pick(this.rim)!, pick(this.rim)!];
            if (sim.far(a, b) < 90 || sim.layout.watersAt[a] !== sim.layout.watersAt[b]) continue;
            // By way of somewhere out in the middle, so it is not just a mast along the edge.
            const middle = pick(this.deep)!;
            const [mx, my] = [middle % w, (middle / w) | 0];
            if (this.fairway[middle] < 7 || Math.min(mx, my, w - mx, h - my) < 14 || sim.layout.watersAt[middle] !== sim.layout.watersAt[a]) continue;
            const [out, on] = [this.course(a, middle, 6), this.course(middle, b, 6)];
            if (!out || !on) continue;
            const path = [...out, ...on];
            const beyond = (i: number): Point => {
                const [x, y] = [(i % w) + 0.5, ((i / w) | 0) + 0.5];
                return { x: x < 1 ? -14 : x > w - 1 ? w + 14 : x, y: y < 1 ? -14 : y > h - 1 ? h + 14 : y };
            };
            const start = beyond(a);
            const kind = sim.people.count >= LINER_TOWN && Math.random() < 0.4 ? "liner" : "cargo";
            const ship = this.launch(kind, { ...start, angle: Math.atan2(path[0].y - start.y, path[0].x - start.x) }, null);
            ship.route = [...path, beyond(b)];
            ship.stage = "sailing";
            sim.announce(kind === "liner" ? "A cruise ship is passing" : "A cargo ship is passing");
            return;
        }
    }

    // Finding the way

    /** A route over water as few straight legs as will do. */
    private course(from: number, to: number, depth: number): Point[] | null {
        const { sim } = this;
        const chart = depth >= 5 ? this.fairway : sim.layout.depth;
        const cost: StepCost = (i) => {
            const d = chart[i];
            if (d === 0 || (depth >= 5 && d < 4)) return Infinity;
            return d >= depth ? 1 : 1 + (depth - d) * 1.5;
        };
        const cells = sim.paths.find(from, to, cost, 16000);
        if (!cells) return null;
        const { w } = sim.world;
        const points = cells.map((i) => ({ x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5 }));
        const legs: Point[] = [];
        for (let k = 0; k < points.length - 1; ) {
            let next = k + 1;
            for (let far = k + 4; far < points.length + 3; far += 4) {
                const j = Math.min(far, points.length - 1);
                if (!this.clear(points[k], points[j], depth, chart)) break;
                next = j;
            }
            legs.push(points[next]);
            k = next;
        }
        return legs;
    }

    private sail(b: Boat, to: number): boolean {
        const from = this.cellOf(b);
        const route = this.outside(b) ? null : this.course(from, to, b.berth?.ferry ? 4 : 2);
        if (!route) return false;
        b.route = route;
        b.stage = "sailing";
        return true;
    }

    private stop(b: Boat, wait: number): void {
        b.route = [];
        b.stage = "stopped";
        b.wait = wait;
    }

    private goHome(b: Boat): void {
        if (b.homeward && b.stage === "sailing") return;
        b.homeward = true;
        if (!this.sail(b, this.cellOf(b.berth!))) this.sink(b);
    }

    private wander(b: Boat): boolean {
        const [near, far] = BOATS[b.kind].range;
        const { sim } = this;
        const { depth, watersAt } = sim.layout;
        const here = this.cellOf(b);
        for (let tries = 0; tries < 12; tries++) {
            const goal = pick(this.deep);
            if (goal === undefined || watersAt[goal] !== b.berth!.waters) continue;
            const d = sim.far(here, goal);
            if (d < near || d > far || (b.kind === "fishing" && depth[goal] < 6)) continue;
            if (this.sail(b, goal)) return true;
        }
        return false;
    }

    // Sailing

    update(dt: number): void {
        this.grow(dt);
        for (const b of this.boats) {
            if (b.booked && this.sim.time > b.booked.until) b.booked = null;
            b.wait -= dt;
            if (b.stage === "sailing") this.steer(b, dt);
            else {
                b.speed = Math.max(0, b.speed - dt * 2);
                if (b.stage === "moored") this.atBerth(b, dt);
                else this.outThere(b);
            }
        }
        this.boats = this.boats.filter((b) => !b.done);
    }

    private atBerth(b: Boat, dt: number): void {
        const { clock, weather, people } = this.sim;
        const { hour } = clock;
        const berth = b.berth!;
        // Swing round to lie along the jetty, whichever way is nearer.
        const lie = Math.abs(turnTo(b.angle, berth.angle)) < Math.PI / 2 ? berth.angle : berth.angle + Math.PI;
        const off = turnTo(b.angle, lie);
        b.angle += Math.sign(off) * Math.min(Math.abs(off), BOATS[b.kind].turn * dt);
        if (b.wait > 0) return;
        if (b.kind === "ferry") {
            const other = this.crossing(berth);
            if (!other || hour < 6 || hour > 21.5) return;
            b.aboard = people.residents.filter((r) => r.errand === "boat" && !r.busy && !r.away && !r.inside && r.at === berth.landing).slice(0, 20);
            for (const r of b.aboard) people.board(r);
            b.berth = other;
            b.homeward = true;
            if (!this.sail(b, this.cellOf(other))) {
                this.disembark(b, berth);
                b.berth = berth;
                b.wait = 20;
            }
        } else if (b.kind === "fishing") {
            // Out before dawn, and sometimes again for the evening tide.
            const tide = (hour > 3.5 && hour < 11) || (hour > 16 && hour < 18);
            if (!tide || weather > 0.6) return;
            b.homeward = false;
            b.stops = 2 + Math.floor(Math.random() * 2);
            if (!this.wander(b)) b.wait = 20;
        } else if (b.crew) {
            b.homeward = false;
            if (!this.wander(b)) this.tieUp(b);
        }
    }

    private outThere(b: Boat): void {
        const { clock, weather } = this.sim;
        const late = b.kind === "fishing" ? weather > 0.75 || (clock.hour > 21 && clock.hour < 23) : !this.goodOut();
        if (b.wait > 0 && !late) return;
        if (late || --b.stops <= 0 || !this.wander(b)) this.goHome(b);
    }

    private steer(b: Boat, dt: number): void {
        const craft = BOATS[b.kind];
        const next = b.route[0];
        if (!next) return this.arrive(b);
        const last = b.route.length === 1;
        const [dx, dy] = [next.x - b.x, next.y - b.y];
        const d = Math.hypot(dx, dy);
        const reach = last ? 0.3 : 1 + craft.half * 0.3;
        if (d < reach) {
            b.route.shift();
            return b.route.length === 0 ? this.arrive(b) : undefined;
        }

        // The last few yards are drifted. Steering at a point that close only circles it.
        const drift = last && d < 3;
        const off = drift ? 0 : turnTo(b.angle, Math.atan2(dy, dx));
        b.angle += Math.sign(off) * Math.min(Math.abs(off), craft.turn * dt);
        let want = craft.speed * Math.max(0.12, Math.cos(off));
        if (b.kind === "sail") {
            // Running with the wind is quick. Beating into it is slow.
            const { wind } = this.sim;
            const withIt = (Math.cos(b.angle) * wind.x + Math.sin(b.angle) * wind.y) / 1.2;
            want *= 0.85 + 0.45 * withIt;
        }
        if (last && b.berth) want = Math.min(want, 0.5 + d * 0.45);
        if (this.givesWay(b)) want *= 0.1;
        b.speed += Math.sign(want - b.speed) * Math.min(Math.abs(want - b.speed), dt * (craft.rank > 2 ? 0.7 : 2.5));

        const step = b.speed * dt;
        // Straight on if there is water there, or else along the route, or else along the shore.
        const [ax, ay] = [Math.cos(b.angle) * step, Math.sin(b.angle) * step];
        const [rx, ry] = [(dx / d) * step, (dy / d) * step];
        const way = [drift ? [rx, ry] : [ax, ay], [rx, ry], [rx, 0], [0, ry]].find(([mx, my]) => Math.abs(mx) + Math.abs(my) > step * 0.3 && (this.afloat(b.x + mx, b.y + my) || (!b.berth && this.outside({ x: b.x + mx, y: b.y + my }))));
        if (way) {
            b.x += way[0];
            b.y += way[1];
        } else if (step > 0) {
            const [cx, cy] = [Math.floor(b.x) + 0.5, Math.floor(b.y) + 0.5];
            Object.assign(b, { x: cx, y: cy, speed: 0 });
            if (!b.berth || !this.sail(b, this.cellOf(b.route[b.route.length - 1]))) this.sink(b);
        }
    }

    /** Holds back for anything bigger that is moving across ahead, and moves off the line of a ship. */
    private givesWay(b: Boat): boolean {
        const mine = BOATS[b.kind];
        let hold = false;
        for (const o of this.boats) {
            if (o === b || o.stage === "moored") continue;
            const [dx, dy] = [o.x - b.x, o.y - b.y];
            const gap = mine.half + BOATS[o.kind].half + 2;
            if (Math.abs(dx) > gap || Math.abs(dy) > gap || Math.hypot(dx, dy) > gap) continue;
            const theirs = BOATS[o.kind].rank;
            if (o.stage === "stopped") {
                if (mine.rank > theirs) o.wait = 0;
                continue;
            }
            const ahead = Math.cos(b.angle) * dx + Math.sin(b.angle) * dy > 0;
            if (ahead && (theirs > mine.rank || (theirs === mine.rank && this.boats.indexOf(o) < this.boats.indexOf(b)))) hold = true;
        }
        return hold;
    }

    private arrive(b: Boat): void {
        if (!b.berth) b.done = true;
        else if (b.homeward) this.tieUp(b);
        else this.stop(b, b.kind === "fishing" ? between(18, 40) : b.kind === "motor" ? between(2, 8) : between(5, 16));
    }

    private tieUp(b: Boat): void {
        const berth = b.berth!;
        Object.assign(b, { x: berth.x, y: berth.y, stage: "moored", route: [], homeward: false, wait: b.kind === "ferry" ? 12 : between(10, 30) });
        this.disembark(b, berth);
    }

    private disembark(b: Boat, berth: Berth): void {
        const { people } = this.sim;
        for (const r of [...b.aboard, ...(b.crew ? [b.crew] : [])]) if (people.residents.includes(r)) people.stepOff(r, berth.landing);
        b.aboard = [];
        b.crew = null;
    }

    /** Takes a boat off the map when its water or its jetty goes, seeing everyone home. */
    private sink(b: Boat): void {
        const { people } = this.sim;
        for (const r of [...b.aboard, ...(b.crew ? [b.crew] : [])]) if (people.residents.includes(r)) people.giveUp(r);
        Object.assign(b, { done: true, aboard: [], crew: null });
    }
}
