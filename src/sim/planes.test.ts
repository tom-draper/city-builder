import { describe, expect, it } from "vitest";
import { cell } from "../world/cell";
import { generateTown } from "../world/generate";
import { Layout } from "../world/layout";
import { M } from "../world/materials";
import { World } from "../world/world";
import { AIRFIELD_TOWN, AIRPORT_TOWN, PILOT_TOWN, type Plane } from "./planes";
import { Simulation } from "./simulation";

function town(people: number): Simulation {
    const world = new World(320, 200);
    world.load(generateTown(320, 200));
    const sim = new Simulation(world, new Layout(world));
    sim.people.populate(people);
    return sim;
}

/** Runs through one long, fine day. */
function fly(sim: Simulation, seconds: number, each: () => void = () => {}, hour = 11) {
    for (let t = 0; t < seconds; t += 0.05) {
        sim.clock.hour = hour;
        sim.weather = 0;
        sim.update(0.05);
        each();
    }
}

describe("planes", { timeout: 40000 }, () => {
    it("stay away until enough people live there, and airlines wait longest", () => {
        const sim = town(0);
        const known = new Set<Plane>();
        fly(sim, 900, () => {
            for (const p of sim.planes) {
                if (known.has(p)) continue;
                known.add(p);
                const airline = p.kind === "airliner" || p.kind === "turboprop";
                const needs = airline ? AIRPORT_TOWN : p.local ? PILOT_TOWN : AIRFIELD_TOWN;
                expect(sim.people.count).toBeGreaterThanOrEqual(needs);
            }
        });
        expect([...known].some((p) => p.kind === "airliner")).toBe(true);
    });

    it("land, park at the terminal and leave again, one at a time on the runway", () => {
        const sim = town(300);
        const parked = new Set<Plane>();
        const left = new Set<Plane>();
        fly(sim, 400, () => {
            const { planes, world } = sim;
            expect(planes.filter((p) => p.cleared).length).toBeLessThanOrEqual(1);
            for (const p of planes) {
                expect(Number.isFinite(p.x + p.y + p.altitude)).toBe(true);
                if (p.altitude === 0) expect(world.at(Math.floor(p.x), Math.floor(p.y))).toBe(M.Runway);
                if (p.stage === "parked") parked.add(p);
                else if (p.altitude > 5 && parked.has(p)) left.add(p);
            }
            const stands = planes.flatMap((p) => p.stand ?? []);
            expect(new Set(stands).size).toBe(stands.length);
        });
        expect(parked.size).toBeGreaterThan(5);
        expect(left.size).toBeGreaterThan(3);
        expect(new Set([...parked].map((p) => p.kind + p.livery)).size).toBeGreaterThan(3);
    });

    it("are flown by people who live there, who come back", () => {
        const sim = town(300);
        let out = 0;
        let back = 0;
        let flying = new Set<Plane>();
        fly(sim, 700, () => {
            const now = new Set(sim.planes.filter((p) => p.pilot));
            for (const p of now) if (!flying.has(p)) out++;
            for (const p of flying) if (!now.has(p) && p.stage === "parked") back++;
            flying = now;
        }, 17);
        expect(out).toBeGreaterThan(0);
        expect(back).toBeGreaterThan(0);
    });

    it("go somewhere else when the runway is rubbed out", () => {
        const sim = town(300);
        fly(sim, 120);
        expect(sim.planes.length).toBeGreaterThan(0);
        const { world, layout } = sim;
        for (let i = 0; i < world.tiles.length; i++) if (world.tiles[i] === M.Runway) world.set(i % world.w, (i / world.w) | 0, cell(M.Grass, 0x7cc04b));
        layout.update();
        sim.worldChanged();
        expect(sim.planes.every((p) => p.altitude > 0)).toBe(true);
        fly(sim, 60);
        expect(sim.planes).toEqual([]);
    });
});
