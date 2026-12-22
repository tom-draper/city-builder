import { describe, expect, it } from "vitest";
import { DRAWINGS } from "./buildings";
import { generateLandscape, generateTown } from "./generate";
import { Layout } from "./layout";
import { World, WORLD_H, WORLD_W } from "./world";

describe("maps", () => {
    it("draws a town people can live in and drive around", () => {
        const world = new World();
        world.load(generateTown(WORLD_W, WORLD_H));
        const layout = new Layout(world);
        expect(layout.population).toBeGreaterThan(300);
        expect(new Set(layout.buildings.map((b) => b.kind))).toEqual(new Set(["home", "flats", "shop", "office", "hall", "barn", "terminal"]));
        expect(layout.gateways.length).toBeGreaterThan(10);
        expect(layout.jetties.map((j) => layout.waters[j.waters].open)).toEqual([true, true]);
        expect(layout.fields.length).toBe(2);
        expect(layout.strips.map((s) => s.service)).toEqual(["airport"]);
    });

    it("draws every building with even rows", () => {
        for (const rows of Object.values(DRAWINGS)) expect(new Set(rows.map((r) => r.length)).size).toBe(1);
    });

    it("makes the same landscape from the same seed", () => {
        expect(generateLandscape(WORLD_W, WORLD_H, 7)).toEqual(generateLandscape(WORLD_W, WORLD_H, 7));
        expect(generateLandscape(WORLD_W, WORLD_H, 7)).not.toEqual(generateLandscape(WORLD_W, WORLD_H, 8));
    });
});
