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

it("says what a wood, a meadow, a pond and a barn still need", () => {
    const fill = (w: World, x: number, y: number, n: number, h: number, m: number) => {
        for (let j = y; j < y + h; j++) for (let i = x; i < x + n; i++) w.set(i, j, cell(m, 0));
    };
    const sim = city((w) => {
        fill(w, 16, 16, 8, 5, M.Tree);
        fill(w, 160, 16, 24, 24, M.Tree);
        fill(w, 16, 80, 16, 16, M.Grass);
        fill(w, 18, 82, 5, 4, M.Flower);
        fill(w, 80, 80, 8, 8, M.Water);
        fill(w, 120, 80, 10, 10, M.Water);
    });
    sim.worldChanged();
    expect(say(sim, 18.5, 18.5)).toBe("Trees. Songbirds want 120 pixels of them together, and there are 40");
    expect(say(sim, 170.5, 20.5)).toBe("Wood. Deer want 150 pixels of quiet grass beside it, and there are 0");
    expect(say(sim, 19.5, 83.5)).toBe("Flowers. Rabbits want 40 pixels of flowers, and there are 20");
    expect(say(sim, 82.5, 82.5)).toBe("Pond. Ducks want 80 pixels of water, and there are 64");
    expect(say(sim, 122.5, 82.5)).toBe("Pond. Ducks want grass or plants most of the way round");
});

it("says what would bring a cat or a dog, and who has one", () => {
    const sim = city((w) => w.load(generateTown(320, 200)));
    sim.people.populate(20);
    const { layout, people, pets, world } = sim;
    const k = layout.buildings.findIndex((b, i) => b.kind === "home" && people.living[i] > 0);
    const b = layout.buildings[k];
    const cell0 = layout.buildingAt.indexOf(k);
    const tag = () => say(sim, (cell0 % 320) + 0.5, ((cell0 / 320) | 0) + 0.5);
    const door = b.doors[0];
    const plant = (m: number) => {
        for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
            const [x, y] = [(door % 320) + dx, ((door / 320) | 0) + dy];
            if ([M.Grass, M.Flower, M.Tree, M.Hedge].includes(world.at(x, y) as never)) world.set(x, y, cell(m, 0));
        }
        layout.update();
        sim.worldChanged();
    };
    pets.cats = [];
    plant(M.Grass);
    expect(tag()).toMatch(/A cat wants 12 pixels of flowers, trees or hedge by the door, and there are 0$/);
    plant(M.Flower);
    expect(tag()).toMatch(/Dogs come once 25 people live in town$/);

    const owner = people.residents.find((r) => r.home === b.key && !r.child)!;
    expect(pets.wish(owner)).toBe(". Would like a dog once 25 people live here");
    people.populate(100);
    const walker = people.residents.find((r) => !r.child && !r.dog)!;
    walker.walks = 2;
    expect(pets.wish(walker)).toBe(". 1 more walk like this and they may want a dog");
    walker.walks = 3;
    expect(pets.wish(walker)).toBe(". Looking for a dog");
    people.residents.find((r) => r.home === b.key && !r.child)!.dog = true;
    expect(tag()).toMatch(/, with a dog$/);
});
