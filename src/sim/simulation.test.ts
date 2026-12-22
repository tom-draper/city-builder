import { describe, expect, it } from "vitest";
import { type Drawing, drawing } from "../world/buildings";
import { generateTown } from "../world/generate";
import { Layout } from "../world/layout";
import { cell } from "../world/cell";
import { M } from "../world/materials";
import { World } from "../world/world";
import { PathFinder } from "./path";
import { Simulation } from "./simulation";

function box(world: World, x: number, y: number, w: number, h: number, material: number) {
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) world.set(tx, ty, cell(material, 0x808080));
}

function run(sim: Simulation, seconds: number, each?: () => void) {
    for (let t = 0; t < seconds; t += 0.05) {
        sim.update(0.05);
        each?.();
    }
}

/** A street that leaves the map on both sides, with buildings along the pavement at `y` and everyone moved in. */
function street(world: World, y: number, buildings: Drawing[], people = Infinity): Simulation {
    box(world, 0, y, world.w, 2, M.Path);
    box(world, 0, y + 2, world.w, 5, M.Road);
    let x = 4;
    for (const name of buildings) {
        const d = drawing(name, { roof: "#883322", wall: "#ffffff", door: "#224466" });
        d.cells.forEach((c, i) => {
            if (c) world.set(x + (i % d.w), y - d.h + Math.floor(i / d.w), c);
        });
        x += d.w + 3;
    }
    const sim = new Simulation(world, new Layout(world));
    sim.people.populate(people);
    return sim;
}

/** Enough homes and work for well over a hundred people. */
const TOWN: Drawing[] = ["tower", "flats", "shop", "flats", "tower", "shop", "flats", "tower"];

describe("path finding", () => {
    it("finds the shortest way round a wall", () => {
        const world = new World(5, 3);
        box(world, 2, 0, 1, 2, M.Hedge);
        const path = new PathFinder(5, 3).find(0, 4, (to) => (world.tiles[to] === M.Hedge ? Infinity : 1));
        expect(path).toHaveLength(9);
    });

    it("returns null when there is no way through", () => {
        const world = new World(5, 3);
        box(world, 2, 0, 1, 3, M.Hedge);
        expect(new PathFinder(5, 3).find(0, 4, (to) => (world.tiles[to] === M.Hedge ? Infinity : 1))).toBeNull();
    });
});

describe("population", () => {
    it("leaves roads, runways and jetties empty when nobody lives there", () => {
        const world = new World(120, 60);
        box(world, 0, 0, 120, 60, M.Grass);
        box(world, 0, 40, 120, 5, M.Road);
        box(world, 5, 5, 90, 6, M.Runway);
        box(world, 100, 0, 20, 30, M.Water);
        box(world, 95, 20, 12, 2, M.Jetty);
        const sim = new Simulation(world, new Layout(world));
        run(sim, 200);
        expect(sim.people.count).toBe(0);
        expect([sim.cars, sim.walkers, sim.planes, sim.boats, sim.animals].map((l) => l.length)).toEqual([0, 0, 0, 0, 0]);
    });

    it("fills homes a family at a time and stops when they are full", () => {
        const world = new World(80, 40);
        const sim = street(world, 25, ["house", "cottage", "shop"], 0);
        const room = sim.layout.population;
        expect(room).toBeGreaterThan(5);
        const counts: number[] = [];
        run(sim, 240, () => counts.push(sim.people.count));
        expect(counts[0]).toBe(0);
        expect(counts[200]).toBeLessThan(room);
        expect(Math.max(...counts)).toBeLessThanOrEqual(room);
        expect(sim.people.count).toBeGreaterThan(room * 0.8);
    });

    it("needs work to grow past a hamlet", () => {
        const world = new World(120, 40);
        const homes = street(world, 25, ["flats", "flats", "flats"]);
        expect(homes.layout.population).toBeGreaterThan(40);
        expect(homes.people.count).toBeLessThan(20);
        expect(homes.people.advice).toContain("work");
        expect(street(new World(120, 40), 25, ["flats", "shop", "shop", "flats"]).people.count).toBeGreaterThan(20);
    });

    it("sends people away when their home is rubbed out", () => {
        const world = new World(120, 40);
        const sim = street(world, 25, ["flats", "shop", "flats"]);
        run(sim, 20);
        box(world, 0, 0, 120, 25, M.Empty);
        sim.layout.update();
        sim.worldChanged();
        expect(sim.people.count).toBe(0);
        expect(sim.walkers).toHaveLength(0);
        run(sim, 5);
    });
});

describe("simulation", () => {
    it("drives cars along roads, on the left", () => {
        const world = new World(200, 50);
        const sim = street(world, 30, TOWN);
        let seen = 0;
        let wrongSide = 0;
        run(sim, 60, () => {
            for (const c of sim.cars) {
                const m = c.mover;
                expect(world.tiles[m.tile]).toBe(M.Road);
                if (c.parked || m.step < 8 || m.path.length - m.step < 8 || m.dx === 0) continue;
                seen++;
                if (((m.tile / 200) | 0) < 34 !== m.dx > 0 && ((m.tile / 200) | 0) !== 34) wrongSide++;
            }
        });
        expect(seen).toBeGreaterThan(100);
        expect(wrongSide / seen).toBeLessThan(0.02);
    });

    it("walks people along the pavement, not the road", () => {
        const world = new World(200, 50);
        const sim = street(world, 30, TOWN);
        sim.clock.hour = 8;
        let seen = 0;
        run(sim, 60, () => {
            for (const p of sim.walkers) {
                seen++;
                expect(world.tiles[p.mover.tile]).not.toBe(M.Road);
            }
        });
        expect(seen).toBeGreaterThan(0);
    });

    it("never changes the drawing", () => {
        const world = new World();
        world.load(generateTown(world.w, world.h));
        const before = world.cells.slice();
        const sim = new Simulation(world, new Layout(world));
        sim.people.populate(Infinity);
        run(sim, 60);
        expect(world.cells).toEqual(before);
        expect(Math.min(sim.cars.length, sim.walkers.length, sim.boats.length, sim.animals.length)).toBeGreaterThan(0);
    });

    it("clears traffic when its road is dug up", () => {
        const world = new World(200, 50);
        const sim = street(world, 30, TOWN);
        run(sim, 20);
        expect(sim.cars.length).toBeGreaterThan(0);
        world.clear();
        sim.layout.update();
        sim.worldChanged();
        expect(sim.cars).toHaveLength(0);
        run(sim, 5);
    });
});
