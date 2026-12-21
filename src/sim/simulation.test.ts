import { describe, expect, it } from "vitest";
import { Layout } from "../world/layout";
import { T } from "../world/tiles";
import { World } from "../world/world";
import { PathFinder } from "./path";
import { Simulation } from "./simulation";

function run(sim: Simulation, seconds: number, each?: () => void) {
    for (let t = 0; t < seconds; t += 0.05) {
        sim.update(0.05);
        each?.();
    }
}

describe("path finding", () => {
    it("finds the shortest way round a wall", () => {
        const world = new World(5, 3);
        world.rect(2, 0, 1, 2, T.Hedge);
        const path = new PathFinder(5, 3).find(0, 4, (to) => (world.tiles[to] === T.Hedge ? Infinity : 1));
        expect(path).toHaveLength(9);
    });

    it("returns null when there is no way through", () => {
        const world = new World(5, 3);
        world.rect(2, 0, 1, 3, T.Hedge);
        expect(new PathFinder(5, 3).find(0, 4, (to) => (world.tiles[to] === T.Hedge ? Infinity : 1))).toBeNull();
    });
});

describe("simulation", () => {
    it("drives cars along roads, on the left", () => {
        const world = new World(60, 10);
        world.rect(0, 4, 60, 2, T.Road);
        const sim = new Simulation(world, new Layout(world));
        let seen = 0;
        let wrongSide = 0;
        run(sim, 60, () => {
            for (const c of sim.cars) {
                const m = c.mover;
                expect(world.tiles[m.tile]).toBe(T.Road);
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
        world.rect(0, 0, 12, 12, T.Grass);
        world.rect(0, 1, 2, 2, T.Farm);
        const sim = new Simulation(world, new Layout(world));
        run(sim, 400);
        expect(sim.animals.length).toBeGreaterThan(0);
        for (const a of sim.animals) expect(world.at(Math.floor(a.x / 8), Math.floor(a.y / 8))).toBe(T.Grass);
    });

    it("clears traffic when its road is dug up", () => {
        const world = new World(60, 10);
        world.rect(0, 4, 60, 2, T.Road);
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
        world.rect(5, 5, 20, 3, T.Runway);
        const sim = new Simulation(world, new Layout(world));
        let parked = false;
        let left = false;
        run(sim, 90, () => {
            for (const p of sim.planes) {
                if (p.stage === "parked") {
                    parked = true;
                    expect(world.at(Math.floor(p.x / 8), Math.floor(p.y / 8))).toBe(T.Runway);
                }
                if (p.stage === "leaving" && p.altitude > 20) left = true;
            }
        });
        expect(parked && left).toBe(true);
    });

    it("launches boats that stay on water", () => {
        const world = new World(40, 30);
        world.rect(0, 0, 40, 25, T.Water);
        world.rect(10, 25, 3, 2, T.Fishing);
        const sim = new Simulation(world, new Layout(world));
        let seen = false;
        run(sim, 200, () => {
            for (const b of sim.boats) {
                seen = true;
                expect(world.tiles[b.mover.tile]).toBe(T.Water);
            }
        });
        expect(seen).toBe(true);
    });
});
