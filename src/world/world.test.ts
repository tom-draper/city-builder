import { describe, expect, it } from "vitest";
import { fillTiles, rectTiles, strokeTiles } from "./brush";
import { History } from "./history";
import { Layout } from "./layout";
import { decodeRuns, encodeRuns, parseSave, serialise } from "./save";
import { T } from "./tiles";
import { World } from "./world";

describe("brush", () => {
    it("fills an entire empty map without overflowing the stack", () => {
        const world = new World();
        expect(fillTiles(world, { x: 0, y: 0 }).size).toBe(world.w * world.h);
    });

    it("stops a fill at other tile types and does not wrap round the edge", () => {
        const world = new World(6, 3);
        world.rect(3, 0, 1, 3, T.Hedge);
        expect(fillTiles(world, { x: 0, y: 0 }).size).toBe(9);
        expect(fillTiles(world, { x: 5, y: 1 }).size).toBe(6);
    });

    it("draws fast drags without gaps", () => {
        const world = new World(20, 20);
        expect(strokeTiles(world, { x: 0, y: 5 }, { x: 19, y: 5 }, 1).size).toBe(20);
    });

    it("clips brushes and rectangles to the map", () => {
        const world = new World(10, 10);
        expect(strokeTiles(world, { x: 0, y: 0 }, { x: 0, y: 0 }, 3).size).toBe(4);
        expect(rectTiles(world, { x: 8, y: 8 }, { x: 30, y: 30 }).size).toBe(4);
    });
});

describe("history", () => {
    it("undoes and redoes a whole stroke at once", () => {
        const world = new World(4, 1);
        const history = new History(world);
        history.apply([0, 1], T.Grass);
        history.apply([1, 2], T.Water);
        history.commit();
        history.undo();
        expect([...world.tiles]).toEqual([0, 0, 0, 0]);
        history.redo();
        expect([...world.tiles]).toEqual([T.Grass, T.Water, T.Water, 0]);
    });

    it("cancels an unfinished stroke without recording it", () => {
        const world = new World(2, 1);
        const history = new History(world);
        history.apply([0], T.Road);
        history.cancel();
        expect(world.tiles[0]).toBe(T.Empty);
        expect(history.canUndo).toBe(false);
    });
});

describe("save", () => {
    it("round-trips a map", () => {
        const world = new World(12, 5);
        world.rect(2, 1, 6, 2, T.Forest);
        const loaded = parseSave(serialise(12, 5, world.tiles, 14, 2.5), 12, 5);
        expect(loaded).toEqual({ tiles: world.tiles, hour: 14, year: 2.5 });
    });

    it("rejects damaged data", () => {
        expect(parseSave("not json", 2, 2)).toBeNull();
        expect(parseSave("null", 2, 2)).toBeNull();
        expect(decodeRuns([1, 3], 4)).toBeNull();
        expect(decodeRuns([99, 4], 4)).toBeNull();
        expect(decodeRuns([1, 400], 4)).toBeNull();
        expect(encodeRuns([1, 1, 2])).toEqual([1, 2, 2, 1]);
    });
});

describe("layout", () => {
    it("joins building tiles without exceeding the size limit", () => {
        const world = new World(20, 10);
        world.rect(0, 0, 12, 4, T.Shop);
        const layout = new Layout(world);
        expect(layout.buildings.map((b) => [b.w, b.h])).toEqual([[6, 4], [6, 4]]);
    });

    it("makes a crossing where paths meet a road from both sides", () => {
        const world = new World(20, 10);
        world.rect(0, 4, 20, 2, T.Road);
        world.rect(7, 0, 1, 4, T.Path);
        expect(new Layout(world).crossing[4 * 20 + 7]).toBe(0);
        world.rect(7, 6, 1, 4, T.Path);
        const layout = new Layout(world);
        expect(layout.crossing[4 * 20 + 7]).toBe(1);
        expect(layout.crossing[4 * 20 + 8]).toBe(0);
    });

    it("treats every map edge as a way in for cars", () => {
        const world = new World(20, 10);
        world.rect(0, 4, 20, 1, T.Road);
        expect(new Set(new Layout(world).carStops)).toEqual(new Set([4 * 20, 4 * 20 + 19]));
    });

    it("only accepts runways long enough to land on", () => {
        const world = new World(40, 10);
        world.rect(0, 0, 13, 3, T.Runway);
        world.rect(0, 5, 20, 3, T.Runway);
        expect(new Layout(world).strips).toEqual([{ x: 0, y: 5, length: 20, width: 3, horizontal: true }]);
    });
});
