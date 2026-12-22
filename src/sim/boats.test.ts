import { describe, expect, it } from "vitest";
import { cell } from "../world/cell";
import { generateTown } from "../world/generate";
import { Layout } from "../world/layout";
import { M } from "../world/materials";
import { World } from "../world/world";
import { FERRY_TOWN, FISHING_TOWN, SHIP_TOWN, type Boat } from "./boats";
import { Simulation } from "./simulation";

function town(people: number): Simulation {
    const world = new World(320, 200);
    world.load(generateTown(320, 200));
    const sim = new Simulation(world, new Layout(world));
    sim.people.populate(people);
    return sim;
}

/** Runs through one long, fine summer day. */
function float(sim: Simulation, seconds: number, hour: number, each: () => void = () => {}) {
    for (let t = 0; t < seconds; t += 0.05) {
        sim.clock.hour = hour;
        sim.clock.year = 1.5;
        sim.weather = 0;
        sim.update(0.05);
        each();
    }
}

describe("boats", () => {
    it("turn up as the town grows, the biggest last", () => {
        const sim = town(0);
        const known = new Set<Boat>();
        float(sim, 1000, 10, () => {
            for (const b of sim.boats) {
                if (known.has(b)) continue;
                known.add(b);
                const needs = { fishing: FISHING_TOWN, ferry: FERRY_TOWN, cargo: SHIP_TOWN, liner: SHIP_TOWN }[b.kind as string] ?? 1;
                expect(sim.people.count).toBeGreaterThanOrEqual(needs);
            }
        });
        expect(new Set([...known].map((b) => b.kind)).size).toBeGreaterThan(4);
    });

    it("stay on the water, and ships cross from edge to edge", () => {
        const sim = town(300);
        const wrong: string[] = [];
        const across = new Set<Boat>();
        float(sim, 500, 10, () => {
            for (const b of sim.boats) {
                const [x, y] = [Math.floor(b.x), Math.floor(b.y)];
                const fine = sim.world.inside(x, y) ? sim.world.at(x, y) === M.Water : !b.berth;
                if (!fine) wrong.push(`${b.kind} at ${b.x} ${b.y}`);
                if (!b.berth) across.add(b);
            }
        });
        expect(wrong).toEqual([]);
        expect(across.size).toBeGreaterThan(0);
        const berths = sim.boats.filter((b) => b.stage === "moored").map((b) => b.berth);
        expect(new Set(berths).size).toBe(berths.length);
    });

    it("are taken out by residents, who come back, and the ferry carries passengers", () => {
        const sim = town(330);
        const out = new Set<unknown>();
        const back = new Set<unknown>();
        let aboard = 0;
        const each = () => {
            for (const b of sim.boats) {
                if (b.crew) out.add(b.crew);
                aboard = Math.max(aboard, b.aboard.length);
            }
            for (const r of out) if (!sim.boats.some((b) => b.crew === r)) back.add(r);
        };
        for (let k = 0; k < 20 && !(out.size > 1 && back.size && aboard); k++) float(sim, 100, 16.5, each);
        expect(out.size).toBeGreaterThan(1);
        expect(back.size).toBeGreaterThan(0);
        expect(aboard).toBeGreaterThan(0);
    });

    it("leave nobody stranded when the sea is filled in", () => {
        const sim = town(330);
        float(sim, 200, 16.5);
        expect(sim.boats.length).toBeGreaterThan(3);
        const { world, layout } = sim;
        for (let i = 0; i < world.tiles.length; i++) if (world.tiles[i] === M.Water) world.set(i % world.w, (i / world.w) | 0, cell(M.Grass, 0x7cc04b));
        layout.update();
        sim.worldChanged();
        expect(sim.boats).toEqual([]);
        float(sim, 5, 16.5);
    });
});
