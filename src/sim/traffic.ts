import { type Field, isRoad } from "../world/layout";
import { M } from "../world/materials";
import { between, pick } from "../world/random";
import { Mover } from "./mover";
import type { StepCost } from "./path";
import type { Simulation } from "./simulation";

export type VehicleKind = "car" | "taxi" | "van" | "lorry" | "bus";
/** Cells from bumper to bumper. */
export const LENGTH: Record<VehicleKind, number> = { car: 3, taxi: 3, van: 4, lorry: 5, bus: 6 };

/** A space at the kerb. The car stops on `road`, then pulls over to `kerb` facing dx, dy. */
export type Bay = { road: number; kerb: number; dx: number; dy: number; car: Vehicle | null };
export type Vehicle = {
    kind: VehicleKind;
    mover: Mover;
    colour: number;
    length: number;
    speed: number;
    waited: number;
    /** 0 in the lane, 1 tucked in at the kerb. */
    side: number;
    bay: Bay | null;
    parked: boolean;
    /** Seconds left at a stop, after which `then` decides what happens next. */
    dwell: number;
    then: (() => void) | null;
    /** What it is up to, for the readout. */
    task: string;
    gone: boolean;
};
export type Bus = { car: Vehicle; stop: number; riders: number };
export type Tractor = { x: number; y: number; dx: number; field: Field; row: number; working: boolean };

const CAR_SPEED = 11;
const MAX_CARS = 150;
/** Cars park at most this far from where they are going. */
const PARKING = 32;
const FURROW = 3;
/** A bus starts running once this many people live here. */
export const BUS_TOWN = 70;

/** Everything on wheels. Each vehicle on the road is there because of somebody or something. */
export class Traffic {
    cars: Vehicle[] = [];
    bays: Bay[] = [];
    /** Places the bus calls at, in order. Empty until the town is big enough to need one. */
    stops: Bay[] = [];
    buses: Bus[] = [];
    tractors: Tractor[] = [];
    private entries: number[] = [];
    private exits: number[] = [];
    private readonly occupied = new Map<number, Vehicle>();

    constructor(private sim: Simulation) {}

    worldChanged(): void {
        const { world, layout } = this.sim;
        const before = new Map(this.bays.map((b) => [b.road * 4 + (b.dx > 0 ? 0 : b.dy > 0 ? 1 : b.dx < 0 ? 2 : 3), b]));
        this.bays = this.findBays().map((b) => before.get(b.road * 4 + (b.dx > 0 ? 0 : b.dy > 0 ? 1 : b.dx < 0 ? 2 : 3)) ?? b);
        const current = new Set(this.bays);
        for (const c of this.cars) {
            if (!isRoad(world.tiles[c.mover.tile]) || (c.parked && c.bay && !current.has(c.bay))) c.gone = true;
        }
        this.sweep();

        // Cars come in on the left, and leave on the left.
        const { w, h } = world;
        const inward = (i: number) => {
            const x = i % w;
            return x === 0 ? 0 : x === w - 1 ? 2 : i < w ? 1 : i >= w * (h - 1) ? 3 : 0;
        };
        const onLeft = (i: number, d: number) => layout.runs[(d + 3) % 4][i] <= layout.runs[(d + 1) % 4][i];
        this.entries = layout.gateways.filter((i) => onLeft(i, inward(i)));
        this.exits = layout.gateways.filter((i) => onLeft(i, (inward(i) + 2) % 4));

        if (this.stops.some((s) => !current.has(s))) this.planStops();
        const fields = layout.fields;
        this.tractors = this.tractors.flatMap((t) => {
            const field = fields.find((f) => f.cells[0] === t.field.cells[0]);
            return field ? [{ ...t, field }] : [];
        });
        for (const field of fields) {
            if (this.tractors.length >= 4 || this.tractors.some((t) => t.field === field)) continue;
            const [x, y] = [field.cells[0] % w, (field.cells[0] / w) | 0];
            this.tractors.push({ x: x + 2, y: y + 1.5, dx: 1, field, row: 0, working: true });
        }
    }

    get full(): boolean {
        return this.cars.length >= MAX_CARS;
    }

    reset(): void {
        this.cars = [];
        this.buses = [];
        this.stops = [];
        this.tractors = [];
        for (const b of this.bays) b.car = null;
        this.bays = [];
    }

    update(dt: number): void {
        this.sendThrough(dt);
        this.sendDeliveries(dt);
        this.runBuses(dt);
        this.move(dt);
        this.plough(dt);
        this.sweep();
    }

    // Getting around

    /** The oncoming side of the road costs more, which keeps traffic on the left at any width. */
    readonly cost: StepCost = (to, _from, dx, dy) => {
        const { world, layout } = this.sim;
        if (!isRoad(world.tiles[to])) return Infinity;
        const { runs } = layout;
        const [left, right] = dx > 0 ? [3, 1] : dx < 0 ? [1, 3] : dy > 0 ? [0, 2] : [2, 0];
        const l = runs[left][to];
        const r = runs[right][to];
        return l < r ? 1 : l === r ? 1.7 : 3.4;
    };

    /** The nearest free parking space to somewhere. */
    bayNear(cell: number, reach = PARKING): Bay | null {
        let best: Bay | null = null;
        let gap = reach + 1;
        for (const b of this.bays) {
            const d = this.sim.far(b.kerb, cell);
            if (b.car || d >= gap || this.stops.includes(b)) continue;
            best = b;
            gap = d;
        }
        return best;
    }

    /** A vehicle already parked in a space. */
    park(kind: VehicleKind, bay: Bay, colour: number): Vehicle {
        const step = bay.dx + bay.dy * this.sim.world.w;
        const path = Array.from({ length: LENGTH[kind] }, (_, k) => bay.road - (LENGTH[kind] - 1 - k) * step);
        const car = this.make(kind, path, colour);
        car.mover.follow(path, path.length - 1);
        [car.mover.dx, car.mover.dy] = [bay.dx, bay.dy];
        Object.assign(car, { bay, parked: true, side: 1 });
        bay.car = car;
        this.cars.push(car);
        return car;
    }

    /** A vehicle coming in from out of town, or null if no road leads here or the way in is blocked. */
    arrive(kind: VehicleKind, colour: number): Vehicle | null {
        const at = pick(this.entries.filter((i) => !this.occupied.has(i)));
        if (at === undefined || this.cars.length >= MAX_CARS) return null;
        const car = this.make(kind, [at], colour);
        this.occupied.set(at, car);
        this.cars.push(car);
        return car;
    }

    /** Sends a vehicle to a parking space, or out of town with "away". False if it cannot get there. */
    send(car: Vehicle, to: Bay | "away", then: () => void): boolean {
        const goal = to === "away" ? pick(this.exits) : to.road;
        if (goal === undefined || (to !== "away" && to.car && to.car !== car)) return false;
        const m = car.mover;
        const path = this.sim.paths.find(m.tile, goal, this.cost);
        if (!path) return false;
        // Keep the stretch behind, so long vehicles have somewhere for their back half to be.
        const tail: number[] = [];
        for (let k = car.length - 1; k > 0; k--) {
            const back = car.parked && car.bay ? m.tile - k * (car.bay.dx + car.bay.dy * this.sim.world.w) : m.path[m.step - k];
            if (back !== undefined && isRoad(this.sim.world.tiles[back])) tail.push(back);
        }
        m.follow([...tail, ...path], tail.length);
        if (car.bay?.car === car) car.bay.car = null;
        car.bay = to === "away" ? null : to;
        if (car.bay) car.bay.car = car;
        car.parked = false;
        car.dwell = 0;
        car.then = then;
        return true;
    }

    /** A taxi for somebody at a building, which then takes them on to somewhere else. */
    callTaxi(from: number, to: number): void {
        const pickup = this.bayNear(from);
        const taxi = pickup && this.arrive("taxi", 0);
        if (!taxi) return;
        const leave = () => this.leaveTown(taxi, "Taxi for hire");
        taxi.task = "Taxi on its way to a passenger";
        const go = this.send(taxi, pickup, () => {
            this.pause(taxi, between(2, 5), () => {
                const drop = this.bayNear(to);
                taxi.task = "Taxi taking a visitor into town";
                if (!drop || !this.send(taxi, drop, () => this.pause(taxi, 2.5, leave))) leave();
            });
        });
        if (!go) taxi.gone = true;
    }

    leaveTown(car: Vehicle, task: string): void {
        car.task = task;
        if (!this.send(car, "away", () => (car.gone = true))) car.gone = true;
    }

    private pause(car: Vehicle, seconds: number, then: () => void): void {
        car.dwell = seconds;
        car.then = then;
    }

    private make(kind: VehicleKind, path: number[], colour: number): Vehicle {
        const mover = new Mover(path, this.sim.world.w);
        return { kind, mover, colour, length: LENGTH[kind], speed: 0, waited: 0, side: 0, bay: null, parked: false, dwell: 0, then: null, task: "", gone: false };
    }

    private sweep(): void {
        if (!this.cars.some((c) => c.gone)) return;
        for (const c of this.cars) if (c.gone && c.bay?.car === c) c.bay.car = null;
        this.cars = this.cars.filter((c) => !c.gone);
        this.buses = this.buses.filter((b) => !b.car.gone);
    }

    /** Straight stretches of kerb where a car can stop without blocking a junction or a crossing. */
    private findBays(): Bay[] {
        const { world, layout } = this.sim;
        const { w, h, tiles } = world;
        const bays: Bay[] = [];
        const beside = (i: number) => tiles[i] === M.Path || tiles[i] === M.Grass || tiles[i] === M.Soil || tiles[i] === M.Sand;
        for (let i = 0; i < tiles.length; i++) {
            if (tiles[i] !== M.Road) continue;
            const x = i % w;
            const y = (i / w) | 0;
            for (let d = 0; d < 4; d++) {
                const dx = [1, 0, -1, 0][d];
                const dy = [0, 1, 0, -1][d];
                if ((dx ? x : y) % 6 !== 0) continue;
                const kx = x + dy;
                const ky = y - dx;
                if (kx < 0 || ky < 0 || kx >= w || ky >= h) continue;
                if (layout.runs[d][i] < 2 || layout.runs[(d + 2) % 4][i] < 5) continue;
                const step = dx + dy * w;
                const side = dy - dx * w;
                let clear = true;
                for (let k = -5; k <= 2 && clear; k++) clear = tiles[i + k * step] === M.Road && beside(i + k * step + side);
                if (clear) bays.push({ road: i, kerb: i + side, dx, dy, car: null });
            }
        }
        return bays;
    }

    // Who is out and why

    /** Traffic passing through, which there is more of the bigger the place gets. */
    private sendThrough(dt: number): void {
        const { sim } = this;
        const wanted = sim.people.count < 10 ? 0 : Math.min(26, sim.layout.gateways.length * 0.9, sim.people.count * 0.12) * sim.clock.activity;
        const passing = this.cars.reduce((n, c) => n + (c.task === "Passing through" ? 1 : 0), 0);
        if (passing >= wanted || !sim.every("through", 0.5, dt)) return;
        const roll = Math.random();
        const car = this.arrive(roll < 0.72 ? "car" : roll < 0.86 ? "van" : "lorry", Math.floor(Math.random() * 8));
        if (!car) return;
        car.task = "Passing through";
        const goal = pick(this.exits.filter((i) => sim.far(i, car.mover.tile) > 24));
        const path = goal === undefined ? null : sim.paths.find(car.mover.tile, goal, this.cost);
        if (path) car.mover.follow(path);
        car.gone = !path;
        car.then = () => (car.gone = true);
    }

    /** Shops, offices and factories need stock, and what a factory makes goes to the shops. */
    private sendDeliveries(dt: number): void {
        const { sim } = this;
        const { hour } = sim.clock;
        const { working } = sim.people;
        if (hour < 5 || hour > 19 || !sim.every("deliveries", 9, dt)) return;
        // Nobody delivers to a shop that nobody has opened.
        const buildings = sim.layout.buildings.filter((_, k) => working[k] > 0);
        const factories = buildings.filter((b) => b.kind === "factory");
        const customers = buildings.filter((b) => b.kind === "shop" || b.kind === "office" || b.kind === "terminal" || b.kind === "factory");
        const to = pick(customers);
        const drop = to && this.bayNear(to.doors[0]);
        if (!drop) return;
        const from = pick(factories.filter((b) => b !== to));
        const depot = from && Math.random() < 0.6 ? this.bayNear(from.doors[0]) : null;
        const big = to.kind === "factory" || depot !== null || (to.kind === "shop" && Math.random() < 0.35);
        const kind = big ? "lorry" : "van";
        const colour = Math.floor(Math.random() * 8);
        const car = depot && depot !== drop ? this.park(kind, depot, colour) : this.arrive(kind, colour);
        if (!car) return;
        const place = to.kind === "terminal" ? "airport" : to.kind;
        car.task = `Delivering to the ${place}${depot ? " from the factory" : ""}`;
        const go = this.send(car, drop, () => {
            car.task = `Unloading at the ${place}`;
            this.pause(car, between(6, 12), () => this.leaveTown(car, "Heading back empty"));
        });
        if (!go) car.gone = true;
    }

    /** Picks well spaced kerbs for a bus to go round, keeping the ones it already uses. */
    private planStops(): void {
        const { sim } = this;
        const current = new Set(this.bays);
        const kept = this.stops.filter((b) => current.has(b));
        if (sim.people.count < BUS_TOWN || this.bays.length < 24) {
            this.stops = [];
            for (const b of this.buses) b.car.gone = true;
            this.sweep();
            return;
        }
        if (kept.length === this.stops.length && kept.length >= 3) return;
        const homes = sim.layout.buildings.filter((b) => b.kind !== "barn").map((b) => b.doors[0]);
        const useful = this.bays.filter((b) => !b.car && homes.some((d) => sim.far(d, b.kerb) < 18));
        const stops = kept;
        while (stops.length < 6) {
            let best: Bay | null = null;
            let gap = 44;
            for (const b of useful) {
                const d = Math.min(...stops.map((s) => sim.far(s.kerb, b.kerb)), stops.length ? Infinity : 45 + Math.random());
                if (d > gap) [best, gap] = [b, d];
            }
            if (!best) break;
            stops.push(best);
        }
        const w = sim.world.w;
        const cx = stops.reduce((n, s) => n + (s.road % w), 0) / stops.length;
        const cy = stops.reduce((n, s) => n + ((s.road / w) | 0), 0) / stops.length;
        const angle = (s: Bay) => Math.atan2(((s.road / w) | 0) - cy, (s.road % w) - cx);
        this.stops = stops.length >= 3 ? stops.sort((a, b) => angle(a) - angle(b)) : [];
        for (const b of this.buses) b.stop %= Math.max(1, this.stops.length);
    }

    private runBuses(dt: number): void {
        const { sim } = this;
        if (sim.every("route", 6, dt)) this.planStops();
        const { hour } = sim.clock;
        const running = hour > 5.5 && hour < 23.5;
        const wanted = !running || this.stops.length < 3 ? 0 : sim.people.count > 220 ? 2 : 1;
        if (this.buses.length >= wanted || !sim.every("buses", 4, dt)) return;
        const stop = Math.floor((this.buses.length * this.stops.length) / 2);
        const car = this.arrive("bus", 0) ?? (this.stops[stop].car ? null : this.park("bus", this.stops[stop], 0));
        if (!car) return;
        const bus: Bus = { car, stop, riders: 0 };
        this.buses.push(bus);
        sim.announce("The town is big enough for a bus.");
        this.nextStop(bus);
    }

    private nextStop(bus: Bus): void {
        const { sim } = this;
        const { car } = bus;
        const { hour } = sim.clock;
        if (this.stops.length < 3 || ((hour > 23.5 || hour < 5.5) && bus.riders === 0)) return this.leaveTown(car, "Bus going back to the depot");
        const at = this.stops[bus.stop % this.stops.length];
        car.task = "Bus";
        const go = this.send(car, at, () => {
            this.pause(car, 3, () => {
                sim.people.boardBus(bus, at);
                bus.stop = (this.stops.indexOf(at) + 1) % Math.max(1, this.stops.length);
                this.nextStop(bus);
            });
            sim.people.leaveBus(bus, at);
        });
        if (go) return;
        // Another bus is still at the stop, or the road there has gone.
        if (at.car) this.pause(car, 2, () => this.nextStop(bus));
        else car.gone = true;
        car.parked = true;
    }

    // Driving

    private move(dt: number): void {
        const { sim } = this;
        const { tiles } = sim.world;
        this.occupied.clear();
        for (const car of this.cars) {
            if (car.parked) continue;
            const m = car.mover;
            for (let k = 0; k < car.length - 1 && k <= m.step; k++) this.occupied.set(m.path[m.step - k], car);
        }
        for (const car of this.cars) {
            const m = car.mover;
            if (car.parked) {
                if (car.dwell > 0 && (car.dwell -= dt) <= 0) car.then?.();
                continue;
            }
            const taken = (i: number | undefined) => i !== undefined && (this.occupied.get(i) ?? car) !== car;
            if (m.done) {
                if (car.bay) car.side = Math.min(1, car.side + dt * 2);
                if (car.bay && car.side < 1) continue;
                car.parked = car.bay !== null;
                car.speed = 0;
                if (car.bay) [m.dx, m.dy] = [car.bay.dx, car.bay.dy];
                car.then?.();
                continue;
            }
            if (car.side > 0) {
                // Pulling out waits for a gap in the traffic.
                if (car.side === 1 && car.waited < 4 && (taken(m.tile) || taken(m.next) || taken(m.path[m.step - 1]) || taken(m.path[m.step - 2]))) car.waited += dt;
                else {
                    car.side = Math.max(0, car.side - dt * 2);
                    car.waited = 0;
                }
                if (car.side > 0.4) continue;
            }
            const next = m.next!;
            if (!isRoad(tiles[next])) {
                const detour = sim.paths.find(m.tile, m.path[m.path.length - 1], this.cost);
                if (detour) m.follow(detour);
                else car.gone = true;
                continue;
            }
            const after = m.path[m.step + 2];
            const pedestrian = sim.layout.isCrossing(next) && !sim.layout.isCrossing(m.tile) && this.crossingAhead(m);
            // After a long wait cars squeeze past, so junctions can never lock up.
            const blocked = (taken(next) || taken(after) || pedestrian) && car.waited < 2.5;
            if (blocked && m.t < 0.15) {
                car.waited += dt;
                car.speed = 0;
                continue;
            }
            const turning = after !== undefined && after - next !== next - m.tile;
            const top = CAR_SPEED * (car.kind === "lorry" || car.kind === "bus" ? 0.78 : 1) * (1 - sim.weather * 0.2);
            const stopping = car.bay && m.path.length - m.step < 5;
            const target = turning || stopping ? top * 0.55 : top;
            car.speed += (target - car.speed) * Math.min(1, dt * (car.length > 4 ? 2.5 : 4));
            m.advance(car.speed * dt);
            if (m.t > 0.5 && m.next !== undefined) {
                this.occupied.set(m.next, car);
                car.waited = 0;
            }
        }
    }

    /** Whether anyone is on the stretch of crossing a car is about to drive over. */
    private crossingAhead(m: Mover): boolean {
        const { layout, people } = this.sim;
        for (let k = m.step + 1; k < m.path.length && layout.isCrossing(m.path[k]); k++) {
            if (people.crossing.has(m.path[k])) return true;
        }
        return false;
    }

    // Farming

    /** Tractors go up and down the furrows by day, and stop when it rains. */
    private plough(dt: number): void {
        const { clock, weather, world, people } = this.sim;
        for (const t of this.tractors) {
            // Fields wait for a farmer.
            t.working = people.farmed && clock.hour > 6.5 && clock.hour < 18.5 && weather < 0.4;
            if (!t.working) continue;
            const y = Math.floor(t.y);
            const inside = (x: number) => x >= 0 && x < world.w && [M.Soil, M.Flower].includes(world.tiles[y * world.w + Math.floor(x)] as 3 | 6);
            if (inside(t.x + t.dx * 2.5)) {
                t.x += t.dx * 3.2 * dt;
                continue;
            }
            const w = world.w;
            const { cells } = t.field;
            const last = (cells[cells.length - 1] / w) | 0;
            const top = (cells[0] / w) | 0;
            const bottom = Math.max(top, ...cells.map((i) => (i / w) | 0));
            t.row = y + FURROW > Math.max(last, bottom) ? 0 : y - top + FURROW;
            const row = cells.filter((i) => ((i / w) | 0) === top + t.row).map((i) => i % w);
            if (row.length === 0) continue;
            t.dx = -t.dx;
            t.y = top + t.row + 0.5;
            t.x = t.dx > 0 ? Math.min(...row) + 2 : Math.max(...row) - 1;
        }
    }
}
