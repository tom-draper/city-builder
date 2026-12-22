import { expect, it } from "vitest";
import { cell } from "../world/cell";
import { generateTown } from "../world/generate";
import { Layout } from "../world/layout";
import { M } from "../world/materials";
import { World } from "../world/world";
import { describe as say, milestone } from "./readout";
import { Simulation } from "./simulation";

function city(draw: (w: World) => void): Simulation {
    const world = new World(320, 200);
    draw(world);
    const layout = new Layout(world);
    layout.update();
    return new Simulation(world, layout);
}

const runway = (w: World) => {
    for (let y = 50; y < 56; y++) for (let x = 20; x < 80; x++) w.set(x, y, cell(M.Runway, 0x5d6068));
};

it("says why an empty runway stays empty", () => {
    const sim = city(runway);
    expect(say(sim, 40.5, 52.5)).toBe("Airstrip. Nobody to fly from it until 15 people live here");
    expect(say(sim, 40.5, 90.5)).toBeNull();
    expect(say(sim, -4, 52)).toBeNull();
    expect(milestone(sim)).toBe("");
});

it("has something to say about everything that moves", () => {
    const sim = city((w) => w.load(generateTown(320, 200)));
    sim.people.populate(300);
    for (let t = 0; t < 120; t += 0.05) {
        sim.clock.hour = 12;
        sim.update(0.05);
    }
    expect(sim.walkers.length).toBeGreaterThan(0);
    for (const t of [...sim.boats, ...sim.planes, ...sim.walkers.map((p) => p.mover), ...sim.cars.map((c) => c.mover)]) {
        expect(say(sim, t.x, t.y)).toBeTruthy();
    }
    sim.layout.buildingAt.forEach((b, i) => {
        if (b >= 0 && i % 7 === 0) expect(say(sim, (i % 320) + 0.5, ((i / 320) | 0) + 0.5)).toMatch(/^[A-Z]/);
    });
});
