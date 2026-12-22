import type { Building } from "../world/layout";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
import { Mover } from "./mover";
import type { StepCost } from "./path";
import type { Simulation } from "./simulation";
import type { Bay, Bus, Vehicle } from "./traffic";

/** A person on the street. Most of the time people are indoors and have no walker. */
export type Walker = { mover: Mover; who: Resident; speed: number; then: (() => void) | null };

type Errand = "home" | "work" | "school" | "shop" | "hall" | "friend" | "stroll" | "boat" | "fly" | "trip" | "away";
type Place = { errand: Errand; cell: number; inside: boolean };

export type Resident = {
    /** A cell of the building they live in, which finds it again after an edit. */
    home: number;
    /** A cell of the building they work in, -1 without a job, or AWAY for a job in another town. */
    work: number;
    child: boolean;
    /** Fixed character from 0 to 1, which sets their hours and habits. */
    seed: number;
    shirt: number;
    skin: number;
    drives: boolean;
    colour: number;
    car: Vehicle | null;
    walker: Walker | null;
    /** Where they are, or last were. */
    at: number;
    /** What they went there for, and whether they are indoors. */
    errand: Errand;
    inside: boolean;
    /** On the way somewhere, aboard something, or out of town. */
    busy: boolean;
    riding: boolean;
    away: boolean;
    /** When they next want a change of scene, in simulation seconds. */
    until: number;
    fails: number;
    /** After a trip that could not be made, they stay in until this time. */
    rest: number;
    leaving: boolean;
    /** How many times they have walked somewhere pretty, which is what makes people want a dog. */
    walks: number;
    dog: boolean;
};

type Ticket = { who: Resident; from: Bay; to: Bay; bus: Bus | null; since: number; then: () => void };

const AWAY = -2;
const MAX_RESIDENTS = 700;
const MAX_WALKERS = 170;
/** This many will settle somewhere with no work, and this many somewhere with no road out. */
const PIONEERS = 12;
const REMOTE = 20;
const PER_JOB = 2;
const ON_FOOT = 40;
/** The furthest anybody walks. */
const WALK = 130;

const GOING: Record<Errand, string> = {
    home: "Heading home",
    work: "Going to work",
    school: "Going to school",
    shop: "Going shopping",
    hall: "Going to the hall",
    friend: "Visiting a friend",
    stroll: "Out for a walk",
    boat: "Going to take the boat out",
    fly: "Going flying",
    trip: "Off on holiday",
    away: "Leaving town",
};

/** The residents. Everything else that moves is here because of them. */
export class People {
    residents: Resident[] = [];
    walkers: Walker[] = [];
    /** Crossing cells with somebody on them. */
    readonly crossing = new Set<number>();
    /** For each building, how many live there, have a job there, and are in at the moment. */
    living: number[] = [];
    working: number[] = [];
    inside: number[] = [];
    private tickets: Ticket[] = [];
    private turn = 0;
    /** Pathfinding is slow, so only one person sets off per update. */
    private planned = false;

    constructor(private sim: Simulation) {}

    get count(): number {
        return this.residents.length;
    }

    /** How many people the homes, the jobs and the roads can support between them. */
    get limit(): number {
        const { layout } = this.sim;
        let jobs = 0;
        for (const b of layout.buildings) jobs += b.jobs;
        const reach = layout.gateways.length > 0 ? MAX_RESIDENTS : REMOTE;
        return Math.min(layout.population, reach, PIONEERS + jobs * PER_JOB);
    }

    /** Whether anybody lives or works in a building. */
    uses(building: number): boolean {
        return (this.living[building] ?? 0) + (this.working[building] ?? 0) > 0;
    }

    /** Whether anybody works on a farm. */
    get farmed(): boolean {
        return this.sim.layout.buildings.some((b, k) => b.kind === "barn" && this.uses(k));
    }

    /** The one thing that would most help the city grow. */
    get advice(): string {
        const { layout } = this.sim;
        const { count, limit } = this;
        if (layout.population === 0) return "Draw a house with a door and someone will move in";
        if (count < limit) return `Room for ${limit - count} more`;
        if (limit === layout.population) return "Every home is full, so draw some more";
        if (limit === REMOTE && layout.gateways.length === 0) return "Take a road to the edge of the map so more can move in";
        return "They need work, so add a shop, an office or a factory";
    }

    worldChanged(): void {
        const { sim } = this;
        const { layout } = sim;
        const room = layout.buildings.map((b) => b.people);
        const posts = layout.buildings.map((b) => b.jobs);
        this.residents = this.residents.filter((r) => {
            const k = layout.buildingAt[r.home];
            if (k >= 0 && room[k]-- > 0) return true;
            this.forget(r);
            return false;
        });
        for (const r of this.residents) {
            if (r.work >= 0) {
                const k = layout.buildingAt[r.work];
                if (k < 0 || posts[k]-- <= 0) r.work = -1;
            }
            // Whatever they were in has been dug up.
            if (r.inside && !r.busy && layout.buildingAt[r.at] < 0 && !this.walkable(r.at)) this.giveUp(r);
        }
        for (const p of [...this.walkers]) if (!this.walkable(p.mover.tile)) this.giveUp(p.who);
        this.tally();
    }

    reset(): void {
        this.residents = [];
        this.walkers = [];
        this.tickets = [];
        this.tally();
    }

    /** Settles this many people straight away, for a city that already had them. */
    populate(n: number): void {
        const goal = Math.min(n, this.limit);
        while (this.count < goal && this.moveIn(goal - this.count, true));
        this.findWork(this.count);
        this.tally();
    }

    update(dt: number): void {
        const { sim } = this;
        this.planned = false;
        if (sim.every("tally", 0.5, dt)) this.tally();
        // Word gets round, so a bigger place grows faster.
        if (sim.every("newcomers", 7 / (1 + this.count / 40), dt)) {
            if (this.count < this.limit) this.moveIn(this.limit - this.count, false);
            else if (this.count > this.limit + 3) {
                const r = pick(this.residents.filter((p) => !p.busy && !p.leaving));
                if (r) r.leaving = true;
            }
            this.findWork(3);
        }

        // Everyone reconsiders what they are doing every couple of seconds.
        this.turn += this.residents.length * dt * 0.5;
        for (; this.turn >= 1 && !this.planned; this.turn--) {
            const r = this.residents.shift()!;
            this.residents.push(r);
            if (!r.busy) this.decide(r);
        }
        this.turn = Math.min(this.turn, this.residents.length);

        for (const r of [...this.residents]) {
            if (!r.car?.gone) continue;
            r.car = null;
            if (r.riding) this.giveUp(r);
        }
        for (const t of [...this.tickets]) {
            const lost = t.bus ? t.bus.car.gone : !sim.traffic.stops.includes(t.from) || sim.time - t.since > 90;
            if (lost || !sim.traffic.stops.includes(t.to)) this.giveUp(t.who);
        }
        this.move(dt);
    }

    /** The building somebody is inside, counting only those who are in. */
    private tally(): void {
        const { buildings, buildingAt } = this.sim.layout;
        this.living = buildings.map(() => 0);
        this.working = buildings.map(() => 0);
        this.inside = buildings.map(() => 0);
        for (const r of this.residents) {
            const home = buildingAt[r.home];
            if (home >= 0) this.living[home]++;
            if (r.work >= 0 && buildingAt[r.work] >= 0) this.working[buildingAt[r.work]]++;
            if (r.busy || !r.inside) continue;
            const k = r.errand === "home" ? home : this.buildingBy(r.at);
            if (k >= 0) this.inside[k]++;
        }
    }

    /** The building a doorstep belongs to. */
    private buildingBy(cell: number): number {
        const { buildingAt, buildings } = this.sim.layout;
        return buildingAt[cell] >= 0 ? buildingAt[cell] : buildings.findIndex((b) => b.doors.includes(cell));
    }

    // Moving in and finding work

    private moveIn(most: number, already: boolean): boolean {
        const { sim } = this;
        const { buildings, buildingAt, roadside, gateways } = sim.layout;
        const room = buildings.map((b) => b.people);
        for (const r of this.residents) if (buildingAt[r.home] >= 0) room[buildingAt[r.home]]--;
        const k = pick(buildings.map((_, i) => i).filter((i) => room[i] > 0));
        if (k === undefined) return false;
        const b = buildings[k];
        const size = Math.min(most, room[k], 1 + Math.floor(Math.random() * 4));
        const connected = roadside[b.doors[0]] >= 0 && gateways.length > 0;
        const family: Resident[] = [];
        for (let n = 0; n < size; n++) {
            family.push({
                home: b.key,
                work: -1,
                child: n >= 2,
                seed: Math.random(),
                shirt: Math.floor(Math.random() * 8),
                skin: family.length ? family[0].skin : Math.floor(Math.random() * 4),
                drives: n === 0 && connected && Math.random() < 0.8,
                colour: Math.floor(Math.random() * 8),
                car: null,
                walker: null,
                at: this.doorOf(b),
                errand: "home",
                inside: true,
                busy: false,
                riding: false,
                away: false,
                until: sim.time + between(5, 60),
                fails: 0,
                rest: 0,
                leaving: false,
                walks: 0,
                dog: false,
            });
        }
        this.residents.push(...family);
        if (!already) this.sim.announce("Somebody is moving in.");
        for (const n of [50, 100, 250, 500]) if (this.count >= n && this.count - size < n) this.sim.announce(`${n} people live here now.`);
        if (already || !connected) return true;

        // They drive in with their things, and carry on in from the kerb.
        const bay = sim.traffic.bayNear(b.doors[0]);
        const car = bay && sim.traffic.arrive("car", family[0].colour);
        if (!car) return true;
        const go = sim.traffic.send(car, bay, () => {
            for (const r of family) {
                if (!this.residents.includes(r)) continue;
                r.riding = false;
                r.car = r.drives ? car : null;
                r.at = bay.kerb;
                if (!this.walk(r, this.doorOf(b), () => this.arrive(r, { errand: "home", cell: this.doorOf(b), inside: true }))) this.giveUp(r);
            }
            if (!family[0].drives) sim.traffic.leaveTown(car, "Removal car heading back");
        });
        if (!go) {
            car.gone = true;
            return true;
        }
        car.task = "Moving in";
        for (const r of family) Object.assign(r, { busy: true, riding: true, inside: false, car });
        return true;
    }

    /** Gives people without a job one that is going, preferring somewhere close. */
    private findWork(most: number): void {
        const { buildings, buildingAt, gateways } = this.sim.layout;
        const posts = buildings.map((b) => b.jobs);
        for (const r of this.residents) if (r.work >= 0 && buildingAt[r.work] >= 0) posts[buildingAt[r.work]]--;
        for (const r of this.residents) {
            if (most <= 0) return;
            if (r.work !== -1 || r.child || r.busy) continue;
            most--;
            let best = -1;
            let score = Infinity;
            for (let k = 0; k < buildings.length; k++) {
                if (posts[k] <= 0 || !this.reaches(r, buildings[k])) continue;
                // A place with nobody running it yet comes first.
                const s = this.sim.far(r.home, buildings[k].key) + between(0, 60) - (posts[k] === buildings[k].jobs ? 80 : 0);
                if (s < score) [best, score] = [k, s];
            }
            if (best >= 0) {
                r.work = buildings[best].key;
                posts[best]--;
            } else if (r.drives && gateways.length > 0 && r.seed < 0.4) r.work = AWAY;
        }
    }

    /** Whether a building is somewhere they could get to from home most days. */
    private reaches(r: Resident, b: Building): boolean {
        return r.drives || this.sim.traffic.buses.length > 0 || this.sim.far(r.home, b.key) < WALK;
    }

    private forget(r: Resident): void {
        this.drop(r);
        if (r.car) r.car.gone = true;
    }

    // Deciding what to do

    private decide(r: Resident): void {
        const { sim } = this;
        if (r.away) {
            if (sim.time > r.until && !r.leaving) this.comeBack(r);
            return;
        }
        if (sim.time < r.rest && !r.leaving) return;
        const want = r.leaving ? this.outOfTown() : this.wish(r);
        if (!want) {
            if (r.leaving) this.remove(r);
            return;
        }
        if (want.errand === r.errand && (want.cell === r.at || want.errand !== "home") && !(want.errand === "stroll" && want.cell !== r.at)) return;
        this.travel(r, want);
    }

    private remove(r: Resident): void {
        this.forget(r);
        this.residents = this.residents.filter((p) => p !== r);
    }

    private outOfTown(): Place | null {
        return this.sim.layout.gateways.length > 0 ? { errand: "away", cell: -1, inside: false } : null;
    }

    /** What somebody would like to be doing now, given the hour, the weather and who they are. */
    private wish(r: Resident): Place {
        const { sim } = this;
        const { clock, layout, weather } = sim;
        const { hour } = clock;
        const home = { errand: "home" as const, cell: this.doorOf(layout.building(r.home)!), inside: true };
        const start = r.child ? 8.2 : 6.6 + r.seed * 2.6;
        const end = r.child ? 15 : start + 8.5;
        const waking = hour > start - 0.8 && hour < 20.5 + r.seed * 2.5;
        if (!waking) return home;
        if (r.child) {
            const school = hour > start && hour < end && this.nearest(r.home, (b) => b.kind === "hall");
            if (school && sim.far(school.key, r.home) < WALK) return { errand: "school", cell: this.doorOf(school), inside: true };
        } else if (r.work !== -1 && hour > start && hour < end) {
            if (r.work === AWAY) return this.outOfTown() ?? home;
            const place = layout.building(r.work);
            if (place) return { errand: "work", cell: this.doorOf(place), inside: true };
        }
        const outdoors = r.errand === "stroll";
        if (outdoors && weather > 0.45) return home;
        if (sim.time < r.until && r.errand !== "work" && r.errand !== "school") return this.stay(r);

        r.until = sim.time + between(12, 40);
        const fine = weather < 0.3;
        const cold = clock.season === 3;
        const roll = Math.random();
        if (r.errand !== "home" && roll < 0.55) return home;
        if (!r.child && fine && hour < 18 && roll < 0.22) {
            const boat = roll < 0.15 ? sim.boatFor(r) : null;
            if (boat !== null) return { errand: "boat", cell: boat, inside: false };
            const plane = sim.planeFor(r);
            if (plane !== null) return { errand: "fly", cell: plane, inside: false };
        }
        if (roll < 0.24) {
            const terminal = sim.departures();
            if (terminal) {
                r.until = sim.time + 90;
                return { errand: "trip", cell: this.doorOf(terminal), inside: true };
            }
        }
        if (roll < 0.44 && hour > 7.5 && hour < 20) {
            const shop = this.nearest(r.at, (b) => b.kind === "shop" && this.reaches(r, b), 3);
            if (shop) return { errand: "shop", cell: this.doorOf(shop), inside: true };
        }
        if (roll < 0.7 && fine && hour > 7 && !(cold && r.seed < 0.6)) {
            const spot = this.niceSpot(r.at);
            if (spot !== null) return { errand: "stroll", cell: spot, inside: false };
        }
        if (roll < 0.78 && hour > 16) {
            const hall = this.nearest(r.at, (b) => b.kind === "hall" && this.reaches(r, b));
            if (hall) return { errand: "hall", cell: this.doorOf(hall), inside: true };
        }
        if (roll < 0.88) {
            const friend = pick(this.residents)!;
            const place = layout.building(friend.home);
            if (friend.home !== r.home && place && sim.far(friend.home, r.home) < 90) return { errand: "friend", cell: this.doorOf(place), inside: true };
        }
        return home;
    }

    private stay(r: Resident): Place {
        return { errand: r.errand, cell: r.at, inside: r.inside };
    }

    private nearest(from: number, fits: (b: Building) => boolean, choice = 1): Building | undefined {
        const near = this.sim.layout.buildings.filter(fits).sort((a, b) => this.sim.far(a.key, from) - this.sim.far(b.key, from));
        return pick(near.slice(0, choice));
    }

    /** The prettiest of a few places nearby. Flowers, trees and water all help, and sand does in summer. */
    private niceSpot(from: number): number | null {
        const { world, clock } = this.sim;
        const { w } = world;
        let best: number | null = null;
        let most = 5;
        for (let tries = 0; tries < 16; tries++) {
            const x = (from % w) + Math.round(between(-42, 42));
            const y = ((from / w) | 0) + Math.round(between(-42, 42));
            const t = world.at(x, y);
            if (t !== M.Grass && t !== M.Sand && t !== M.Jetty && t !== M.Path) continue;
            let score = t === M.Sand ? [2, 9, 2, 0][clock.season] : t === M.Path ? -2 : 0;
            for (let dy = -4; dy <= 4; dy += 2) {
                for (let dx = -4; dx <= 4; dx += 2) {
                    const n = world.at(x + dx, y + dy);
                    score += n === M.Flower ? 1.5 : n === M.Tree || n === M.Water ? 1 : n === M.Road ? -2 : 0;
                }
            }
            if (score > most) [best, most] = [y * w + x, score];
        }
        return best;
    }

    private doorOf(b: Building): number {
        return b.doors[b.doors.length >> 1];
    }

    // Getting there

    private travel(r: Resident, to: Place): void {
        if (this.walkers.length >= MAX_WALKERS && !r.walker) return;
        const { sim } = this;
        this.planned = true;
        r.busy = true;
        const from = r.at;
        r.errand = to.errand;
        const arrive = () => this.arrive(r, to);
        if (to.errand === "away") {
            if (!this.drive(r, null, () => this.goneAway(r, between(60, 110)))) {
                if (r.leaving) this.remove(r);
                else this.giveUp(r);
            }
            return;
        }
        const far = sim.far(from, to.cell);
        if (far > ON_FOOT && this.driveTo(r, to.cell, arrive)) return;
        if (far > ON_FOOT && this.catchBus(r, to.cell, arrive)) return;
        if (far < WALK && this.walk(r, to.cell, arrive)) return;
        if (!this.driveTo(r, to.cell, arrive)) this.giveUp(r);
    }

    private arrive(r: Resident, to: Place): void {
        r.busy = false;
        r.at = to.cell;
        r.errand = to.errand;
        r.inside = to.inside;
        r.fails = 0;
        if (to.inside) this.unseat(r);
        if (to.errand === "stroll") r.walks++;
        if (to.errand === "boat" && !this.sim.castOff(r)) r.until = 0;
        if (to.errand === "fly" && !this.sim.takeOff(r)) r.until = 0;
    }

    /** Hands somebody over to a boat or a plane, which brings them back with `stepOff`. */
    board(r: Resident): void {
        this.unseat(r);
        r.busy = true;
        r.inside = false;
    }

    stepOff(r: Resident, cell: number): void {
        r.busy = false;
        r.at = cell;
        r.inside = false;
        r.until = 0;
        r.walker = this.appear(r);
    }

    /** Takes holidaymakers waiting in a terminal, and brings back any whose holiday is over. */
    fly(terminal: Building): { on: number; off: number } {
        const door = this.doorOf(terminal);
        const { time } = this.sim;
        const back = this.residents.filter((r) => r.away && r.errand === "trip" && time > r.until);
        for (const r of back) Object.assign(r, { away: false, busy: false, at: door, inside: true, until: 0 });
        const on = this.residents.filter((r) => !r.busy && !r.away && r.errand === "trip" && r.at === door && !back.includes(r));
        for (const r of on) this.goneAway(r, between(100, 260));
        return { on: on.length, off: back.length };
    }

    private goneAway(r: Resident, seconds: number): void {
        this.unseat(r);
        if (r.leaving) return this.remove(r);
        if (r.errand !== "trip" && r.car) {
            r.car.gone = true;
            r.car = null;
        }
        Object.assign(r, { away: true, busy: false, riding: false, inside: false, until: this.sim.time + seconds });
    }

    private comeBack(r: Resident): void {
        if (r.errand === "trip") {
            // Normally they fly, but not if the airport has gone.
            if (!this.sim.departures() && this.sim.time > r.until + 120) this.giveUp(r);
            return;
        }
        const { traffic, layout } = this.sim;
        const door = this.doorOf(layout.building(r.home)!);
        const bay = traffic.bayNear(door);
        const car = bay && traffic.arrive("car", r.colour);
        // The way in may only be busy, so give it a few goes.
        if (!car) {
            if (this.sim.time > r.until + 40) this.giveUp(r);
            return;
        }
        this.planned = true;
        Object.assign(r, { away: false, busy: true, riding: true, car, errand: "home" });
        car.task = "Driving home";
        if (!traffic.send(car, bay, () => this.getOut(r, bay, door, () => this.arrive(r, { errand: "home", cell: door, inside: true })))) this.giveUp(r);
    }

    private getOut(r: Resident, bay: Bay, cell: number, then: () => void): void {
        r.riding = false;
        r.at = bay.kerb;
        if (r.car) r.car.task = "Parked";
        if (!this.walk(r, cell, then)) this.giveUp(r);
    }

    private driveTo(r: Resident, cell: number, then: () => void): boolean {
        const { traffic } = this.sim;
        return r.drives && traffic.bayNear(cell) !== null && this.drive(r, cell, (bay) => this.getOut(r, bay!, cell, then));
    }

    /** Walks to the car, or gets it out of the garage, and drives near to a cell, or out of town with null. */
    private drive(r: Resident, to: number | null, then: (bay: Bay | null) => void): boolean {
        const { traffic, far } = this.sim;
        if (!r.drives) return false;
        if (r.car && (!r.car.bay || far(r.car.bay.kerb, r.at) > 40)) {
            if (r.errand !== "home" && !r.inside) return false;
            r.car.gone = true;
            r.car = null;
        }
        if (!r.car) {
            const bay = traffic.bayNear(r.at);
            if (!bay || traffic.full) return false;
            r.car = traffic.park("car", bay, r.colour);
        }
        const { car } = r;
        if (!car) return false;
        return this.walk(r, car.bay!.kerb, () => {
            this.unseat(r);
            r.riding = true;
            car.task = GOING[r.errand].replace("Going", "Driving");
            // Spaces fill up, so the choice is left until they set off.
            const bay = to === null ? null : traffic.bayNear(to);
            if ((to !== null && !bay) || !traffic.send(car, bay ?? "away", () => then(bay))) this.giveUp(r);
        });
    }

    private catchBus(r: Resident, cell: number, then: () => void): boolean {
        const { traffic, far, time } = this.sim;
        if (traffic.buses.length === 0) return false;
        const closest = (to: number) => traffic.stops.reduce((a, b) => (far(b.kerb, to) < far(a.kerb, to) ? b : a));
        const from = closest(r.at);
        const to = closest(cell);
        if (from === to || far(from.kerb, r.at) > 40 || far(to.kerb, cell) > 40) return false;
        return this.walk(r, from.kerb, () => {
            const arrive = () => {
                r.at = to.kerb;
                if (!this.walk(r, cell, then)) this.giveUp(r);
            };
            this.tickets.push({ who: r, from, to, bus: null, since: time, then: arrive });
        });
    }

    boardBus(bus: Bus, at: Bay): void {
        for (const t of this.tickets) {
            if (t.bus || t.from !== at || bus.riders >= 14 || !t.who.walker?.mover.done) continue;
            t.bus = bus;
            bus.riders++;
            this.unseat(t.who);
        }
    }

    leaveBus(bus: Bus, at: Bay): void {
        const off = this.tickets.filter((t) => t.bus === bus && t.to === at);
        this.tickets = this.tickets.filter((t) => !off.includes(t));
        bus.riders -= off.length;
        for (const t of off) t.then();
    }

    /** Anything can be dug up at any time, so whoever is stranded turns up at home. */
    giveUp(r: Resident): void {
        this.drop(r);
        const home = this.sim.layout.building(r.home);
        if (r.car && !r.car.parked) {
            r.car.gone = true;
            r.car = null;
        }
        Object.assign(r, { busy: false, riding: false, away: false, inside: true, errand: "home", until: this.sim.time + between(10, 40) });
        if (home) r.at = this.doorOf(home);
        r.rest = this.sim.time + between(8, 20);
        if (++r.fails >= 3 && r.work !== -1) [r.work, r.fails] = [-1, 0];
    }

    /** Takes somebody off the street and out of any queue. */
    private drop(r: Resident): void {
        this.unseat(r);
        for (const t of this.tickets) if (t.who === r && t.bus) t.bus.riders--;
        this.tickets = this.tickets.filter((t) => t.who !== r);
    }

    private unseat(r: Resident): void {
        if (!r.walker) return;
        this.walkers = this.walkers.filter((p) => p !== r.walker);
        r.walker = null;
    }

    private appear(r: Resident): Walker {
        const walker: Walker = { mover: new Mover([r.at], this.sim.world.w), who: r, speed: r.child ? between(2.8, 3.5) : between(2.3, 3.2), then: null };
        this.walkers.push(walker);
        return walker;
    }

    // Walking

    walkable(i: number): boolean {
        const t = this.sim.world.tiles[i];
        return t === M.Path || t === M.Crossing || t === M.Door || t === M.Jetty || (t <= M.Soil && t !== M.Tree && t !== M.Water);
    }

    private readonly walkCost: StepCost = (to) => {
        if (!this.walkable(to)) return Infinity;
        const t = this.sim.world.tiles[to];
        return t === M.Flower ? 5 : t <= M.Soil ? 2.6 : 1;
    };

    private walk(r: Resident, to: number, then: () => void): boolean {
        const from = r.walker ? r.walker.mover.tile : r.at;
        const path = this.sim.paths.find(from, to, this.walkCost, 14000);
        if (!path) return false;
        r.inside = false;
        r.walker ??= this.appear(r);
        r.walker.mover.follow(path);
        r.walker.then = then;
        return true;
    }

    private move(dt: number): void {
        const { layout, weather } = this.sim;
        const hurry = 1 + weather * 0.4;
        this.crossing.clear();
        for (const p of [...this.walkers]) {
            const m = p.mover;
            if (m.done) {
                const { then } = p;
                p.then = null;
                p.who.at = m.tile;
                then?.();
                continue;
            }
            if (!this.walkable(m.next!)) {
                const detour = this.sim.paths.find(m.tile, m.path[m.path.length - 1], this.walkCost, 14000);
                if (detour) m.follow(detour);
                else this.giveUp(p.who);
                continue;
            }
            const onRoad = layout.isCrossing(m.tile) || layout.isCrossing(m.next!);
            m.advance(p.speed * hurry * (onRoad ? 1.8 : 1) * dt);
            if (onRoad) {
                this.crossing.add(m.tile);
                if (m.next !== undefined) this.crossing.add(m.next);
            }
        }
    }

    /** What somebody on the street is up to, for the readout. */
    describe(p: Walker): string {
        if (this.tickets.some((t) => t.who === p.who && !t.bus) && p.mover.done) return "Waiting for the bus";
        if (this.sim.pets.walked(p.who)) return "Walking the dog";
        const doing = p.mover.done && p.who.errand === "stroll" ? "Enjoying the view" : GOING[p.who.errand];
        return p.who.errand === "stroll" ? doing + this.sim.pets.wish(p.who) : doing;
    }
}
