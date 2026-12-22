import { describe, expect, it } from "vitest";
import { fillCells, rectCells, strokeCells } from "./brush";
import { cell, similar, speckle } from "./cell";
import { History } from "./history";
import { Layout } from "./layout";
import { M } from "./materials";
import { decodeRuns, encodeRuns, parseSave, serialise } from "./save";
import { copyStamp, flipStamp, stampCells } from "./stamp";
import { World } from "./world";

const GRASS = cell(M.Grass, 0x7cc04b);
const WATER = cell(M.Water, 0x3d9be0);
const ROAD = cell(M.Road, 0x4b4e57);

function box(world: World, x: number, y: number, w: number, h: number, c: number): void {
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) world.set(tx, ty, c);
}

describe("brush", () => {
    it("fills an entire empty map without overflowing the stack", () => {
        const world = new World();
        expect(fillCells(world, { x: 0, y: 0 }).size).toBe(world.w * world.h);
    });

    it("stops a fill at other pixels and does not wrap round the edge", () => {
        const world = new World(6, 3);
        box(world, 3, 0, 1, 3, ROAD);
        expect(fillCells(world, { x: 0, y: 0 }).size).toBe(9);
        expect(fillCells(world, { x: 5, y: 1 }).size).toBe(6);
    });

    it("fills through speckle but not into another shade", () => {
        const world = new World(12, 1);
        for (let x = 0; x < 8; x++) world.set(x, 0, speckle(GRASS, x, 0));
        for (let x = 8; x < 12; x++) world.set(x, 0, cell(M.Grass, 0x4d8a35));
        expect(fillCells(world, { x: 0, y: 0 }).size).toBe(8);
    });

    it("draws fast drags without gaps", () => {
        const world = new World(20, 20);
        expect(strokeCells(world, { x: 0, y: 5 }, { x: 19, y: 5 }, 1).size).toBe(20);
    });

    it("clips brushes and rectangles to the map", () => {
        const world = new World(10, 10);
        expect(strokeCells(world, { x: 0, y: 0 }, { x: 0, y: 0 }, 3).size).toBe(4);
        expect(rectCells(world, { x: 8, y: 8 }, { x: 30, y: 30 }).size).toBe(4);
    });
});

describe("cells", () => {
    it("keeps the material apart from the colour", () => {
        expect(similar(cell(M.Paint, 0xffffff), cell(M.Wall, 0xffffff))).toBe(false);
        expect(speckle(GRASS, 3, 4)).toBe(speckle(GRASS, 3, 4));
        expect(speckle(0, 3, 4)).toBe(0);
    });
});

describe("history", () => {
    it("undoes and redoes a whole stroke at once", () => {
        const world = new World(4, 1);
        const history = new History(world);
        history.apply([[0, GRASS], [1, GRASS]]);
        history.apply([[1, WATER], [2, WATER]]);
        history.commit();
        history.undo();
        expect([...world.cells]).toEqual([0, 0, 0, 0]);
        history.redo();
        expect([...world.cells]).toEqual([GRASS, WATER, WATER, 0]);
        expect([...world.tiles]).toEqual([M.Grass, M.Water, M.Water, M.Empty]);
    });

    it("cancels an unfinished stroke without recording it", () => {
        const world = new World(2, 1);
        const history = new History(world);
        history.apply([[0, ROAD]]);
        history.cancel();
        expect(world.tiles[0]).toBe(M.Empty);
        expect(history.canUndo).toBe(false);
    });
});

describe("stamp", () => {
    it("places a copy, leaving what shows through its empty pixels", () => {
        const world = new World(8, 2);
        world.set(0, 0, ROAD);
        world.set(1, 1, GRASS);
        const stamp = copyStamp(world, { x: 1, y: 1 }, { x: 0, y: 0 })!;
        expect([...stampCells(world, stamp, { x: 4, y: 0 })]).toEqual([[4, ROAD], [13, GRASS]]);
        expect([...flipStamp(stamp).cells]).toEqual([0, ROAD, GRASS, 0]);
        expect(stampCells(world, stamp, { x: 7, y: 0 }).size).toBe(1);
    });
});

describe("save", () => {
    it("round-trips a map with every colour intact", () => {
        const world = new World(12, 5);
        box(world, 2, 1, 6, 2, cell(M.Tree, 0x123456));
        world.set(0, 0, cell(M.Paint, 0));
        const loaded = parseSave(serialise(12, 5, world.cells, 14, 2.5, 30, { deer: 3 }), 12, 5);
        expect(loaded).toEqual({ cells: world.cells, hour: 14, year: 2.5, people: 30, wild: { deer: 3 } });
    });

    it("rejects damaged data", () => {
        expect(parseSave("not json", 2, 2)).toBeNull();
        expect(parseSave("null", 2, 2)).toBeNull();
        expect(decodeRuns([GRASS], [0, 3], 4)).toBeNull();
        expect(decodeRuns([GRASS], [1, 4], 4)).toBeNull();
        expect(decodeRuns([99 * 2 ** 24], [0, 4], 4)).toBeNull();
        expect(decodeRuns([GRASS], [0, 400], 4)).toBeNull();
        expect(encodeRuns([GRASS, GRASS, ROAD])).toEqual({ colours: [GRASS, ROAD], runs: [0, 2, 1, 1] });
    });
});

describe("layout", () => {
    it("treats any connected blob as a building, whatever its shape", () => {
        const world = new World(20, 10);
        box(world, 1, 1, 5, 2, cell(M.Roof, 0xff00ff));
        world.set(2, 3, cell(M.Door, 0));
        box(world, 12, 4, 1, 3, cell(M.Wall, 0xffffff));
        const { buildings } = new Layout(world);
        expect(buildings.map((b) => b.cells)).toEqual([11, 3]);
        expect(buildings[0].doors).toEqual([3 * 20 + 2]);
    });

    it("finds where roads run off the map", () => {
        const world = new World(20, 10);
        box(world, 0, 4, 20, 1, ROAD);
        expect(new Set(new Layout(world).gateways)).toEqual(new Set([4 * 20, 4 * 20 + 19]));
    });

    it("measures how much road lies either side", () => {
        const world = new World(20, 10);
        box(world, 0, 3, 20, 4, ROAD);
        const [, down, , up] = new Layout(world).runs;
        expect([down[4 * 20 + 5], up[4 * 20 + 5]]).toEqual([2, 1]);
    });

    it("only accepts runways long enough to land on", () => {
        const world = new World(60, 14);
        box(world, 0, 0, 20, 3, cell(M.Runway, 0));
        box(world, 0, 6, 40, 5, cell(M.Runway, 0));
        expect(new Layout(world).strips).toMatchObject([{ x: 0, y: 6, length: 40, width: 5, horizontal: true, service: "airstrip" }]);
    });

    it("keeps grazing inside a fence", () => {
        const world = new World(20, 3);
        box(world, 0, 0, 20, 3, GRASS);
        box(world, 0, 0, 2, 3, cell(M.Barn, 0));
        box(world, 8, 0, 1, 3, cell(M.Fence, 0));
        const { pasture } = new Layout(world);
        expect([pasture[7], pasture[9]]).toEqual([6, 0]);
    });

    it("keeps a herd in its paddock when the barn has one", () => {
        const world = new World(100, 80);
        box(world, 0, 0, 100, 80, GRASS);
        box(world, 40, 20, 41, 31, cell(M.Fence, 0));
        box(world, 41, 21, 39, 29, GRASS);
        box(world, 50, 14, 8, 7, cell(M.Barn, 0));
        const { pasture } = new Layout(world);
        const at = (x: number, y: number) => pasture[y * 100 + x] > 0;
        expect([at(54, 25), at(79, 49), at(54, 12), at(45, 16)]).toEqual([true, true, false, false]);
    });

    it("works out what a building is for", () => {
        const world = new World(160, 60);
        const window = (x: number, y: number, w: number) => box(world, x, y, w, 1, cell(M.Window, 0));
        const build = (x: number, w: number, h: number) => {
            box(world, x, 2, w, h, cell(M.Wall, 0));
            world.set(x + 1, h + 1, cell(M.Door, 0));
        };
        build(2, 8, 8);
        window(4, 5, 2);
        build(20, 14, 8);
        window(22, 5, 9);
        build(40, 12, 24);
        for (let y = 4; y < 24; y += 4) window(42, y, 2), window(47, y, 2);
        build(60, 12, 24);
        for (let y = 4; y < 24; y += 4) window(61, y, 10);
        build(80, 14, 12);
        build(100, 14, 12);
        world.set(102, 3, cell(M.Chimney, 0));
        expect(new Layout(world).buildings.map((b) => b.kind)).toEqual(["home", "shop", "flats", "office", "hall", "factory"]);
    });

    it("grows an airstrip into an airport as it is given buildings and room", () => {
        const world = new World(80, 40);
        const layout = new Layout(world);
        const runway = (x: number, y: number, w: number, h: number) => box(world, x, y, w, h, cell(M.Runway, 0));
        const strip = () => {
            layout.update();
            return layout.strips[0];
        };
        runway(5, 2, 60, 6);
        expect(strip()).toMatchObject({ service: "airstrip", stands: [] });
        box(world, 20, 24, 5, 5, cell(M.Wall, 0));
        expect(strip().service).toBe("airstrip");
        box(world, 20, 18, 5, 6, cell(M.Wall, 0));
        expect(strip()).toMatchObject({ service: "airfield", stands: [] });
        box(world, 20, 20, 20, 8, cell(M.Wall, 0));
        expect(strip().service).toBe("airport");
        runway(10, 8, 4, 12);
        runway(10, 8, 50, 11);
        expect(strip()).toMatchObject({ y: 2, width: 6, service: "airport" });
        expect(strip().stands.length).toBeGreaterThan(2);
        expect(strip().stands[0]).toMatchObject({ reach: 5, dy: 1 });
    });

    it("tells a pond from the sea", () => {
        const world = new World(60, 30);
        box(world, 0, 0, 30, 30, WATER);
        box(world, 40, 10, 8, 6, WATER);
        box(world, 28, 10, 8, 2, cell(M.Jetty, 0));
        const { waters, jetties } = new Layout(world);
        expect(waters.map((b) => b.open)).toEqual([true, false]);
        expect(waters[1]).toMatchObject({ cells: 48, depth: 3 });
        expect(jetties).toHaveLength(1);
        expect(jetties[0].waters).toBe(0);
    });
});
