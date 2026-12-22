import type { Stand, Strip } from "../world/layout";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
import { Mover } from "./mover";
import type { StepCost } from "./path";
import type { Resident } from "./people";
import type { Simulation } from "./simulation";

export type PlaneKind = "prop" | "biplane" | "jet" | "turboprop" | "airliner";

/** `reach` is the clear space a kind needs around it to park, `speed` how fast it flies. */
export const PLANES: Record<PlaneKind, { reach: number; speed: number; name: string }> = {
    prop: { reach: 3, speed: 14, name: "Light aircraft" },
    biplane: { reach: 3, speed: 12, name: "Biplane" },
    jet: { reach: 3, speed: 23, name: "Private jet" },
    turboprop: { reach: 5, speed: 17, name: "Island hopper" },
    airliner: { reach: 5, speed: 20, name: "Airliner" },
};

/** How many people it takes before somebody buys a plane, visitors fly in, and airlines take an interest. */
export const PILOT_TOWN = 15;
export const AIRFIELD_TOWN = 45;
export const AIRPORT_TOWN = 100;

const CRUISE = 20;
const TAXI = 6;
const TOUCHDOWN = 5;
/** Where a landing is either cleared or sent round again. */
const DECISION = -55;
const LIVERIES = 5;

type Stage = "flying" | "final" | "rollout" | "taxi" | "parked" | "pushback" | "lining up" | "take-off";
type Point = { x: number; y: number };

export type Plane = {
    kind: PlaneKind;
    livery: number;
    x: number;
    y: number;
    /** Radians, 0 to the right and turning clockwise. */
    angle: number;
    altitude: number;
    speed: number;
    stage: Stage;
    strip: Strip | null;
    /** 1 to land and take off towards the right or down, -1 the other way. */
    dir: 1 | -1;
    /** Where it parks. Without one it stops on the runway. */
    stand: Stand | null;
    /** It has the runway to itself. */
    cleared: boolean;
    mover: Mover | null;
    route: Point[];
    /** What happens at the end of the route. */
    then: "land" | "leave";
    wait: number;
    tries: number;
    /** Lives here, rather than visiting. */
    local: boolean;
    pilot: Resident | null;
    booked: { who: Resident; until: number } | null;
    done: boolean;
};

/** Everything to do with runways: who flies, when, and which way. */
export class Airways {
    planes: Plane[] = [];
    private last: string[] = [];

    constructor(private readonly sim: Simulation) {}

    reset(): void {
        this.planes = [];
    }

    /** Runways are found afresh after every edit, so planes look for theirs again. */
    worldChanged(): void {
        const { layout, world } = this.sim;
        const paved = (x: number, y: number) => world.inside(x, y) && world.at(Math.floor(x), Math.floor(y)) === M.Runway;
        for (const p of this.planes) {
            const old = p.strip;
            if (!old) continue;
            const x = old.x + (old.horizontal ? old.length : old.width) / 2;
            const y = old.y + (old.horizontal ? old.width : old.length) / 2;
            p.strip =
                layout.strips.find((s) => {
                    const [w, h] = s.horizontal ? [s.length, s.width] : [s.width, s.length];
                    return s.horizontal === old.horizontal && x >= s.x && x < s.x + w && y >= s.y && y < s.y + h;
                }) ?? null;
            const stand = p.stand;
            if (stand) p.stand = p.strip?.stands.find((s) => this.sim.far(s.cell, stand.cell) <= 2) ?? (p.stage === "parked" ? stand : null);
            if (p.altitude > 1) {
                if (!p.strip) this.leave(p);
                continue;
            }
            const cut = p.mover?.path.slice(p.mover.step).some((i) => world.tiles[i] !== M.Runway);
            if (!p.strip || cut || !paved(p.x, p.y)) this.remove(p);
        }
        this.sweep();
    }

    update(dt: number): void {
        for (const strip of this.sim.layout.strips) this.schedule(strip, dt);
        for (const p of this.planes) this.fly(p, dt);
        this.sweep();
    }

    /** Whether airlines fly from here yet. */
    serves(strip: Strip): boolean {
        const { people } = this.sim;
        return strip.service === "airport" && people.count >= AIRPORT_TOWN && people.working[strip.building] > 0;
    }

    /** Finds somebody a plane of their own to fly, and holds it for them. */
    book(who: Resident): number | null {
        const { sim } = this;
        if (who.seed < 0.45 || !this.goodForSmall()) return null;
        const plane = this.planes.find((p) => p.local && p.stage === "parked" && p.wait <= 0 && !p.pilot && !p.booked);
        if (!plane?.strip) return null;
        const door = sim.layout.buildings[plane.strip.building]?.doors[0];
        const meet = door ?? this.beside(plane);
        if (meet === null || meet === undefined) return null;
        plane.booked = { who, until: sim.time + 300 };
        return meet;
    }

    board(who: Resident): boolean {
        const plane = this.planes.find((p) => p.booked?.who === who && p.stage === "parked");
        if (!plane) return false;
        plane.booked = null;
        plane.pilot = who;
        plane.wait = 3;
        this.sim.people.board(who);
        return true;
    }

    // Who flies

    private schedule(strip: Strip, dt: number): void {
        const { sim } = this;
        const { count } = sim.people;
        const { hour } = sim.clock;
        const here = this.planes.filter((p) => p.strip === strip);
        if (count < PILOT_TOWN || here.some((p) => p.altitude > 1 && p.then === "land")) return;
        const key = `${strip.x},${strip.y}`;

        // Somebody in town takes up flying. A bare strip only has room for one of them.
        const locals = here.filter((p) => p.local).length;
        const small = strip.stands.filter((s) => s.reach === 3).length || strip.stands.length / 2;
        const wanted = strip.service === "airstrip" ? 1 : Math.min(small, 1 + Math.floor(count / 60));
        if (locals < wanted && this.goodForSmall() && sim.every(`local ${key}`, 25, dt)) {
            if (this.arrive(strip, Math.random() < 0.65 ? "prop" : "biplane", true)) sim.announce("Somebody in town has bought a plane");
            return;
        }
        if (strip.service === "airstrip") return;

        if (this.serves(strip) && hour > 5.8 && hour < 21.5 && sim.every(`flight ${key}`, Math.max(9, Math.min(40, 3600 / count)), dt)) {
            if (this.arrive(strip, Math.random() < 0.7 ? "airliner" : "turboprop", false)) sim.announce("The first flight is coming in to land");
            return;
        }
        if (count >= AIRFIELD_TOWN && this.goodForSmall() && sim.every(`visitor ${key}`, Math.max(28, Math.min(70, 3200 / count)), dt)) {
            this.arrive(strip, pick(["prop", "biplane", "jet", "jet"] as const)!, false);
        }
    }

    /** Small planes keep to daylight and fair weather. */
    private goodForSmall(): boolean {
        return this.sim.clock.darkness < 0.25 && this.sim.weather < 0.4;
    }

    private arrive(strip: Strip, kind: PlaneKind, local: boolean): boolean {
        const { reach, speed } = PLANES[kind];
        const roomy = strip.stands.filter((s) => s.reach >= reach);
        const free = roomy.filter((s) => !this.planes.some((p) => p.stand === s));
        // Small planes leave the big stands to the airliners where they can.
        const stand = free.sort((a, b) => a.reach - b.reach)[0] ?? null;
        // Only a runway with nowhere to park has planes stopping on it, one at a time.
        if (!stand && (roomy.length > 0 || this.planes.some((p) => p.strip === strip))) return false;
        const dir = this.intoWind(strip);
        const plane: Plane = {
            kind,
            livery: this.livery(kind),
            x: 0,
            y: 0,
            angle: 0,
            altitude: CRUISE,
            speed,
            stage: "final",
            strip,
            dir,
            stand,
            cleared: false,
            mover: null,
            route: [],
            then: "land",
            wait: 0,
            tries: 0,
            local,
            pilot: null,
            booked: null,
            done: false,
        };
        const { ux, uy } = this.axis(plane, strip);
        // Straight in from beyond the edge of the map, a little off the line so it has to turn on to it.
        const { w, h } = this.sim.world;
        let back = 90;
        const at = (n: number) => this.point(strip, dir, -n);
        while (back < 400 && inBounds(at(back), w, h, 12)) back += 10;
        const start = at(back);
        const off = between(-14, 14);
        Object.assign(plane, { x: start.x - uy * off, y: start.y + ux * off, angle: Math.atan2(uy, ux) });
        this.planes.push(plane);
        return true;
    }

    /** Never the same livery twice running. */
    private livery(kind: PlaneKind): number {
        const used = this.last.filter((l) => l.startsWith(kind)).slice(-2);
        const fresh = Array.from({ length: LIVERIES }, (_, k) => k).filter((k) => !used.includes(`${kind}${k}`));
        const choice = pick(fresh)!;
        this.last = [...this.last.slice(-12), `${kind}${choice}`];
        return choice;
    }

    /** Planes land and take off into the wind. */
    private intoWind(strip: Strip): 1 | -1 {
        const { wind } = this.sim;
        return (strip.horizontal ? wind.x : wind.y) > 0 ? -1 : 1;
    }

    // Flying

    private axis(p: Plane, strip: Strip): { ux: number; uy: number } {
        return strip.horizontal ? { ux: p.dir, uy: 0 } : { ux: 0, uy: p.dir };
    }

    /** A point on the centre line, measured from the end planes land on. */
    private point(strip: Strip, dir: number, along: number, side = 0): Point {
        const a = dir > 0 ? along : strip.length - along;
        const c = strip.width / 2 + side;
        return strip.horizontal ? { x: strip.x + a, y: strip.y + c } : { x: strip.x + c, y: strip.y + a };
    }

    private along(p: Plane, strip: Strip): number {
        const a = strip.horizontal ? p.x - strip.x : p.y - strip.y;
        return p.dir > 0 ? a : strip.length - a;
    }

    private fly(p: Plane, dt: number): void {
        const { strip } = p;
        if (p.stage === "flying" || !strip) return this.cruise(p, dt);
        const { ux, uy } = this.axis(p, strip);
        const heading = Math.atan2(uy, ux);
        const { speed } = PLANES[p.kind];

        if (p.stage === "final") {
            const before = this.along(p, strip);
            const aim = this.point(strip, p.dir, before + 16);
            this.turn(p, Math.atan2(aim.y - p.y, aim.x - p.x), dt);
            p.speed = speed;
            this.forward(p, dt);
            const along = this.along(p, strip);
            p.altitude = Math.min(p.altitude, Math.max(0.2, (TOUCHDOWN - along) * 0.17));
            if (before < DECISION && along >= DECISION) {
                if (this.busy(p) || p.dir !== this.intoWind(strip)) return this.goRound(p, strip);
                p.cleared = true;
            }
            if (along > -14) {
                const line = this.point(strip, p.dir, along);
                const ease = Math.min(1, dt * 4);
                p.x += (line.x - p.x) * ease;
                p.y += (line.y - p.y) * ease;
            }
            if (along >= TOUCHDOWN) {
                Object.assign(p, this.point(strip, p.dir, along), { angle: heading, altitude: 0, stage: "rollout" });
                this.smoke(p);
                this.planTaxi(p, strip);
            }
        } else if (p.stage === "rollout") {
            // Braking that always comes to rest at the turning, whatever the length.
            const along = this.along(p, strip);
            const stop = p.wait;
            p.speed = Math.max(3, speed * Math.sqrt(Math.max(0, (stop - along) / (stop - TOUCHDOWN))));
            this.forward(p, dt);
            if (this.along(p, strip) >= stop - 0.4) {
                if (p.mover) p.stage = "taxi";
                else this.parkUp(p);
            }
        } else if (p.stage === "taxi" || p.stage === "lining up") {
            const m = p.mover!;
            m.advance(TAXI * dt);
            Object.assign(p, m.trail(0));
            this.turn(p, Math.atan2(m.dy, m.dx), dt, 4);
            if (!m.done) return;
            p.mover = null;
            if (p.stage === "taxi") return this.parkUp(p);
            Object.assign(p, { stage: "take-off", speed: 0, wait: 1.2 });
        } else if (p.stage === "parked") {
            this.turn(p, p.stand ? Math.atan2(p.stand.dy, p.stand.dx) : p.angle, dt, 3);
            p.wait -= dt;
            if (p.booked && this.sim.time > p.booked.until) p.booked = null;
            const going = p.local ? p.pilot : this.flyingNow(p);
            if (p.wait > 0 || !going || this.busy(p) || this.planes.some((o) => o !== p && o.strip === strip && o.stage === "final" && this.along(o, strip) > -120)) return;
            Object.assign(p, { cleared: true, stage: "pushback", wait: p.stand ? 1.6 : 0 });
            if (!p.local) this.passengers(p, strip);
        } else if (p.stage === "pushback") {
            p.wait -= dt;
            const back = { x: p.x - Math.cos(p.angle) * 2.5 * dt, y: p.y - Math.sin(p.angle) * 2.5 * dt };
            if (p.wait > 0 && this.sim.world.at(Math.floor(back.x), Math.floor(back.y)) === M.Runway) return void Object.assign(p, back);
            p.dir = this.intoWind(strip);
            const path = this.taxiway(p, this.cell(p), this.cell(this.point(strip, p.dir, 4)));
            if (!path) return this.remove(p);
            Object.assign(p, { stage: "lining up", mover: new Mover(path, this.sim.world.w), stand: null });
        } else {
            if (p.altitude === 0) this.turn(p, heading, dt, 3);
            p.wait -= dt;
            if (p.wait > 0) return;
            const line = this.point(strip, p.dir, this.along(p, strip));
            Object.assign(p, line, { angle: heading });
            p.speed = Math.min(speed, p.speed + (speed ** 2 / (2 * strip.length * 0.6)) * dt);
            this.forward(p, dt);
            const past = this.along(p, strip);
            if (past > strip.length * 0.62 || p.altitude > 0) p.altitude += p.speed * 0.17 * dt;
            if (p.altitude > 3) p.cleared = false;
            if (past > strip.length + 25) this.depart(p, strip);
        }
    }

    private cruise(p: Plane, dt: number): void {
        const { w, h } = this.sim.world;
        p.speed = PLANES[p.kind].speed;
        p.altitude = Math.min(CRUISE, p.altitude + 3 * dt);
        const to = p.route[0];
        if (p.then === "leave" && !inBounds(p, w, h, 30)) return this.remove(p);
        if (to) {
            this.turn(p, Math.atan2(to.y - p.y, to.x - p.x), dt);
            if (Math.hypot(to.x - p.x, to.y - p.y) < p.speed * 1.1) p.route.shift();
        } else if (p.then === "land" && p.strip) p.stage = "final";
        this.forward(p, dt);
    }

    /** Off home, or for a look round the town if somebody local is flying. */
    private depart(p: Plane, strip: Strip): void {
        p.stage = "flying";
        p.cleared = false;
        if (!p.pilot) return this.leave(p);
        const { buildings } = this.sim.layout;
        const { w } = this.sim.world;
        const sights = Array.from({ length: 5 }, () => pick(buildings)!.key).map((c) => ({ x: c % w, y: (c / w) | 0 }));
        const mx = sights.reduce((n, s) => n + s.x, 0) / sights.length;
        const my = sights.reduce((n, s) => n + s.y, 0) / sights.length;
        sights.sort((a, b) => Math.atan2(a.y - my, a.x - mx) - Math.atan2(b.y - my, b.x - mx));
        p.route = [...sights, ...this.circuit(p, strip).slice(1)];
        p.then = "land";
    }

    private leave(p: Plane): void {
        const { w, h } = this.sim.world;
        const angle = p.angle + between(-1.1, 1.1);
        const far = w + h;
        Object.assign(p, { stage: "flying", cleared: false, strip: null, stand: null, then: "leave" });
        p.route = [{ x: p.x + Math.cos(angle) * far, y: p.y + Math.sin(angle) * far }];
    }

    private goRound(p: Plane, strip: Strip): void {
        if (++p.tries > 4 && !p.pilot) return this.leave(p);
        p.dir = this.intoWind(strip);
        p.stage = "flying";
        p.route = this.circuit(p, strip);
    }

    /** Along the runway, then back beside it to line up again. */
    private circuit(p: Plane, strip: Strip): Point[] {
        const { h, w } = this.sim.world;
        // Round whichever side has more of the town to look at.
        const middle = this.point(strip, p.dir, strip.length / 2, 45);
        const side = inBounds(middle, w, h, 0) ? 45 : -45;
        return [this.point(strip, p.dir, strip.length + 30), this.point(strip, p.dir, strip.length + 25, side), this.point(strip, p.dir, -80, side), this.point(strip, p.dir, -115, side / 3)];
    }

    private busy(p: Plane): boolean {
        return this.planes.some((o) => o !== p && o.strip === p.strip && o.cleared);
    }

    private flyingNow(p: Plane): boolean {
        const { hour } = this.sim.clock;
        return PLANES[p.kind].reach === 5 ? hour > 5.8 && hour < 23 : this.goodForSmall();
    }

    // On the ground

    /** Works out where to turn off the runway and how to get to the stand from there. */
    private planTaxi(p: Plane, strip: Strip): void {
        p.wait = strip.length - 5;
        p.mover = null;
        if (!p.stand) return;
        const path = this.taxiway(p, this.cell(this.point(strip, p.dir, p.wait)), p.stand.cell);
        if (!path) return void (p.stand = null);
        // Heading back up the runway only makes sense as far as there is still room to stop.
        const { w } = this.sim.world;
        let from = 0;
        path.forEach((i, k) => {
            const at = { x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5 };
            const a = this.along({ ...p, ...at }, strip);
            const across = strip.horizontal ? at.y - strip.y : at.x - strip.x;
            if (k === from + 1 && a <= p.wait && a > strip.length * 0.6 && Math.abs(across - strip.width / 2) < 1) from = k;
        });
        if (from) p.wait = this.along({ ...p, x: (path[from] % w) + 0.5, y: ((path[from] / w) | 0) + 0.5 }, strip);
        p.mover = new Mover(path.slice(from), w);
    }

    private taxiway(p: Plane, from: number, to: number): number[] | null {
        const { world, paths } = this.sim;
        const { w, tiles } = world;
        const parked = this.planes.filter((o) => o !== p && o.stage === "parked");
        const cost: StepCost = (i) => {
            if (tiles[i] !== M.Runway) return Infinity;
            const x = i % w;
            const y = (i / w) | 0;
            const roomy = [-2, 2].every((d) => world.at(x + d, y) === M.Runway && world.at(x, y + d) === M.Runway);
            const blocked = parked.some((o) => Math.max(Math.abs(o.x - x), Math.abs(o.y - y)) < PLANES[o.kind].reach + 3);
            return 1 + (roomy ? 0 : 3) + (blocked ? 8 : 0);
        };
        return paths.find(from, to, cost, 9000);
    }

    private parkUp(p: Plane): void {
        const { sim } = this;
        const strip = p.strip!;
        p.stage = "parked";
        p.speed = 0;
        // Whoever is stopped on the runway keeps it, apart from a local whose strip it is.
        p.cleared = !p.stand && !p.local;
        p.wait = p.local ? 20 : p.stand ? between(18, 45) : 8;
        if (p.pilot) {
            const door = sim.layout.buildings[strip.building]?.doors[0] ?? this.beside(p);
            if (sim.people.residents.includes(p.pilot)) {
                if (door === null || door === undefined) sim.people.giveUp(p.pilot);
                else sim.people.stepOff(p.pilot, door);
            }
            p.pilot = null;
        }
        if (!p.local) this.passengers(p, strip);
        // The strip has grown into an airfield since, and there is nowhere here to keep it.
        if (p.local && !p.stand && strip.service !== "airstrip") p.local = false;
    }

    /** Holidaymakers get on and off, and visitors need a lift into town. */
    private passengers(p: Plane, strip: Strip): void {
        const { sim } = this;
        const terminal = sim.layout.buildings[strip.building];
        if (!terminal || PLANES[p.kind].reach < 5) return;
        sim.people.fly(terminal);
        if (p.stage !== "parked") return;
        const sights = sim.layout.buildings.filter((b) => ["shop", "hall", "office", "flats"].includes(b.kind));
        const sight = pick(sights);
        if (sight) sim.traffic.callTaxi(terminal.doors[0], sight.doors[0] ?? sight.key);
    }

    /** Somewhere to stand near a plane, off the runway. */
    private beside(p: Plane): number | null {
        const { w } = this.sim.world;
        for (let r = 2; r < 16; r++) {
            for (const [dx, dy] of [[0, r], [0, -r], [r, 0], [-r, 0]]) {
                const [x, y] = [Math.floor(p.x) + dx, Math.floor(p.y) + dy];
                if (this.sim.world.inside(x, y) && this.sim.people.walkable(y * w + x)) return y * w + x;
            }
        }
        return null;
    }

    // Small helpers

    private cell(p: Point): number {
        return Math.floor(p.y) * this.sim.world.w + Math.floor(p.x);
    }

    private forward(p: Plane, dt: number): void {
        p.x += Math.cos(p.angle) * p.speed * dt;
        p.y += Math.sin(p.angle) * p.speed * dt;
    }

    private turn(p: Plane, to: number, dt: number, rate = 0.95): void {
        const gap = Math.atan2(Math.sin(to - p.angle), Math.cos(to - p.angle));
        p.angle += Math.sign(gap) * Math.min(Math.abs(gap), rate * dt);
    }

    /** Tyres touching down. */
    private smoke(p: Plane): void {
        for (let k = 0; k < 6; k++) this.sim.dust(this.cell(p));
    }

    private remove(p: Plane): void {
        p.done = true;
        if (p.pilot && this.sim.people.residents.includes(p.pilot)) this.sim.people.giveUp(p.pilot);
        p.pilot = null;
    }

    private sweep(): void {
        if (this.planes.some((p) => p.done)) this.planes = this.planes.filter((p) => !p.done);
    }
}

function inBounds(p: Point, w: number, h: number, margin: number): boolean {
    return p.x > -margin && p.y > -margin && p.x < w + margin && p.y < h + margin;
}
