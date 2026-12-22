import { describe, expect, it } from "vitest";
import { generateTown } from "../world/generate";
import { Layout } from "../world/layout";
import { M } from "../world/materials";
import { World } from "../world/world";
import { Simulation } from "./simulation";

const W = 320;
const H = 200;

function town(people: number): Simulation {
    const world = new World(W, H);
    world.load(generateTown(W, H));
    const layout = new Layout(world);
    layout.update();
    const sim = new Simulation(world, layout);
    if (people) sim.people.populate(people);
    sim.clock.year = 1.5;
    return sim;
}

function run(sim: Simulation, seconds: number, hour: number): void {
    for (let t = 0; t < seconds; t += 0.1) {
        sim.clock.hour = hour;
        sim.weather = 0;
        sim.update(0.1);
    }
}

describe("wildlife", () => {
    it("keeps a barn empty until somebody works there, then builds one kind of herd up slowly", () => {
        const empty = town(0);
        empty.people.update = () => {};
        run(empty, 60, 12);
        expect(empty.animals).toHaveLength(0);

        const sim = town(300);
        run(sim, 15, 12);
        const early = sim.animals.length;
        run(sim, 90, 12);
        expect(early).toBeLessThan(4);
        expect(sim.animals.length).toBeGreaterThan(early);
        for (const barn of new Set(sim.animals.map((a) => a.barn))) {
            expect(new Set(sim.animals.filter((a) => a.barn === barn).map((a) => a.kind)).size).toBe(1);
        }
    });

    it("lets the herd out to graze by day and brings it in at night", () => {
        const sim = town(300);
        sim.wildlife.stock();
        run(sim, 60, 12);
        const out = sim.animals.filter((a) => !a.indoors);
        expect(out.length).toBeGreaterThan(2);
        for (const a of out) expect(sim.layout.pasture[Math.floor(a.y) * W + Math.floor(a.x)]).toBeGreaterThan(0);
        run(sim, 90, 22);
        expect(sim.animals.every((a) => a.indoors)).toBe(true);
    });

    it("sits birds in trees and on water, and puts them up when something is built beside them", () => {
        const sim = town(0);
        run(sim, 120, 12);
        expect(new Set(sim.birds.map((b) => b.kind)).has("songbird")).toBe(true);
        for (const b of sim.birds.filter((d) => d.kind === "duck")) {
            expect(sim.world.at(Math.floor(b.x), Math.floor(b.y))).toBe(M.Water);
        }
        let sitting = sim.birds.find((b) => b.kind === "songbird" && b.perch && b.height === 0);
        for (let k = 0; k < 60 && !sitting; k++) {
            run(sim, 2, 12);
            sitting = sim.birds.find((b) => b.kind === "songbird" && b.perch && b.height === 0);
        }
        sim.dust(Math.floor(sitting!.y) * W + Math.floor(sitting!.x));
        run(sim, 2, 12);
        expect(sitting!.height).toBeGreaterThan(1);
    });

    it("has no birds over an empty map", () => {
        const world = new World(W, H);
        const layout = new Layout(world);
        layout.update();
        const sim = new Simulation(world, layout);
        run(sim, 120, 12);
        expect(sim.birds).toHaveLength(0);
    });
});
