import { describe, expect, it } from "vitest";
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

describe("simulation", () => {
    it("drives cars along roads, on the left", () => {
        const world = new World(60, 10);
        box(world, 0, 4, 60, 2, M.Road);
        const sim = new Simulation(world, new Layout(world));
        let seen = 0;
        let wrongSide = 0;
        run(sim, 60, () => {
            for (const c of sim.cars) {
                const m = c.mover;
                expect(world.tiles[m.tile]).toBe(M.Road);
                if (m.step < 3 || m.path.length - m.step < 4 || m.dx === 0) continue;
                seen++;
                if (((m.tile / 60) | 0) !== (m.dx > 0 ? 4 : 5)) wrongSide++;
            }
        });
        expect(seen).toBeGreaterThan(0);
        expect(wrongSide).toBe(0);
    });

    it("keeps animals grazing at the map edge without failing", () => {
        const world = new World(12, 12);
        box(world, 0, 0, 12, 12, M.Grass);
        box(world, 0, 1, 2, 2, M.Barn);
        const sim = new Simulation(world, new Layout(world));
        run(sim, 400);
        expect(sim.animals.length).toBeGreaterThan(0);
        for (const a of sim.animals) expect(world.at(Math.floor(a.x), Math.floor(a.y))).toBe(M.Grass);
    });

    it("walks people between doors along the path, not the road", () => {
        const world = new World(60, 14);
        box(world, 0, 0, 60, 14, M.Water);
        box(world, 4, 2, 50, 3, M.Path);
        box(world, 4, 5, 50, 3, M.Road);
        for (const x of [6, 30, 50]) box(world, x, 1, 1, 1, M.Door);
        const sim = new Simulation(world, new Layout(world));
        sim.clock.hour = 12;
        let seen = 0;
        run(sim, 60, () => {
            for (const p of sim.walkers) {
                seen++;
                expect([M.Path, M.Door]).toContain(world.tiles[p.mover.tile]);
            }
        });
        expect(seen).toBeGreaterThan(0);
    });

    it("never changes the drawing", () => {
        const world = new World();
        world.load(generateTown(world.w, world.h));
        const before = world.cells.slice();
        const sim = new Simulation(world, new Layout(world));
        run(sim, 60);
        expect(world.cells).toEqual(before);
        expect(Math.min(sim.cars.length, sim.walkers.length, sim.boats.length, sim.animals.length)).toBeGreaterThan(0);
    });

    it("clears traffic when its road is dug up", () => {
        const world = new World(60, 10);
        box(world, 0, 4, 60, 2, M.Road);
        const layout = new Layout(world);
        const sim = new Simulation(world, layout);
        run(sim, 20);
        expect(sim.cars.length).toBeGreaterThan(0);
        world.clear();
        layout.update();
        sim.worldChanged();
        expect(sim.cars).toHaveLength(0);
        run(sim, 5);
    });

    it("lands planes and sends them off again", () => {
        const world = new World(60, 20);
        box(world, 5, 5, 50, 5, M.Runway);
        const sim = new Simulation(world, new Layout(world));
        let parked = false;
        let left = false;
        run(sim, 90, () => {
            for (const p of sim.planes) {
                if (p.stage === "parked") {
                    parked = true;
                    expect(world.at(Math.floor(p.x), Math.floor(p.y))).toBe(M.Runway);
                }
                if (p.stage === "leaving" && p.altitude > 5) left = true;
            }
        });
        expect(parked && left).toBe(true);
    });

    it("launches boats that stay on water", () => {
        const world = new World(40, 30);
        box(world, 0, 0, 40, 25, M.Water);
        box(world, 10, 20, 1, 6, M.Jetty);
        const sim = new Simulation(world, new Layout(world));
        let seen = false;
        run(sim, 200, () => {
            for (const b of sim.boats) {
                seen = true;
                expect(world.tiles[b.mover.tile]).toBe(M.Water);
            }
        });
        expect(seen).toBe(true);
    });
});
