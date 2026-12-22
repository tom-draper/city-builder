import { describe, expect, it } from "vitest";
import { cell } from "../world/cell";
import { generateTown } from "../world/generate";
import { Layout } from "../world/layout";
import { M } from "../world/materials";
import { World } from "../world/world";
import { GARDEN } from "./pets";
import { Simulation } from "./simulation";

function town(people: number): Simulation {
    const world = new World(320, 200);
    world.load(generateTown(320, 200));
    const layout = new Layout(world);
    layout.update();
    const sim = new Simulation(world, layout);
    sim.people.populate(people);
    return sim;
}

function run(sim: Simulation, seconds: number): void {
    for (let t = 0; t < seconds; t += 0.1) {
        sim.clock.hour = 12;
        sim.weather = 0;
        sim.pets.update(0.1);
    }
}

describe("pets", () => {
    it("gives a dog only to people who have found somewhere to walk, once the town is big enough", () => {
        const small = town(20);
        for (const r of small.people.residents) r.walks = 5;
        run(small, 120);
        expect(small.pets.dogs).toBe(0);

        const sim = town(100);
        run(sim, 60);
        expect(sim.pets.dogs).toBe(0);
        for (const r of sim.people.residents.slice(0, 50)) r.walks = 5;
        run(sim, 200);
        expect(sim.pets.dogs).toBeGreaterThan(3);
        expect(sim.pets.dogs).toBeLessThanOrEqual(8);
        expect(sim.people.residents.every((r) => !r.dog || (r.walks >= 3 && !r.child))).toBe(true);
    });

    it("keeps cats only where there is a garden, and lets them wander close by", () => {
        const sim = town(300);
        // A bare town, with one garden.
        const { world, layout } = sim;
        for (let i = 0; i < world.tiles.length; i++) {
            const t = world.tiles[i];
            if (t === M.Flower || t === M.Tree || t === M.Hedge) world.set(i % 320, (i / 320) | 0, cell(M.Grass, 0));
        }
        layout.update();
        sim.worldChanged();
        run(sim, 100);
        expect(sim.pets.cats).toHaveLength(0);

        const home = layout.buildings.find((b, k) => b.kind === "home" && sim.people.living[k] > 0)!;
        const [x, y] = [home.doors[0] % 320, (home.doors[0] / 320) | 0];
        let planted = 0;
        for (let d = 2; d <= 5; d++) for (let dx = -4; dx <= 4; dx++) for (const dy of [d, -d]) {
            if (world.at(x + dx, y + dy) !== M.Grass) continue;
            world.set(x + dx, y + dy, cell(M.Flower, 0));
            planted++;
        }
        expect(planted).toBeGreaterThanOrEqual(GARDEN);
        layout.update();
        sim.worldChanged();
        run(sim, 200);
        expect(sim.pets.cats.length).toBeGreaterThan(0);
        for (const c of sim.pets.cats) {
            const door = layout.building(c.home)!.doors[0];
            expect(Math.hypot(c.x - (door % 320), c.y - ((door / 320) | 0))).toBeLessThan(12);
        }
    });
});
