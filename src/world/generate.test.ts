import { describe, expect, it } from "vitest";
import { generateLandscape, generateTown } from "./generate";
import { Layout } from "./layout";
import { T } from "./tiles";
import { World } from "./world";

function layoutOf(tiles: Uint8Array): Layout {
    const world = new World();
    world.load(tiles);
    return new Layout(world);
}

describe("maps", () => {
    it("starts with a town people can live in and drive around", () => {
        const layout = layoutOf(generateTown(192, 120));
        expect(layout.population).toBeGreaterThan(500);
        expect(layout.carStops.length).toBeGreaterThan(50);
        expect(layout.strips.length).toBe(1);
    });

    it("makes the same landscape from the same seed", () => {
        expect(generateLandscape(192, 120, 7)).toEqual(generateLandscape(192, 120, 7));
        expect(generateLandscape(192, 120, 7)).not.toEqual(generateLandscape(192, 120, 8));
    });
});

describe("crossings", () => {
    it("stripes the ends of a block, not the whole street", () => {
        const world = new World(40, 12);
        world.rect(0, 4, 40, 1, T.Path);
        world.rect(0, 5, 40, 2, T.Road);
        world.rect(0, 7, 40, 1, T.Path);
        const layout = new Layout(world);
        const row = [...layout.crossing.slice(5 * 40, 6 * 40)];
        expect(row.filter(Boolean).length).toBe(4);
        expect(row.slice(0, 2)).toEqual([1, 1]);
    });

    it("stripes a single path meeting a road", () => {
        const world = new World(40, 12);
        world.rect(0, 5, 40, 2, T.Road);
        world.rect(20, 0, 1, 5, T.Path);
        world.rect(20, 7, 1, 5, T.Path);
        const layout = new Layout(world);
        expect(layout.crossing.reduce((n, c) => n + (c ? 1 : 0), 0)).toBe(2);
    });
});
