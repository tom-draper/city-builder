import { expect, it } from "vitest";
import { cell } from "../world/cell";
import { Layout } from "../world/layout";
import { M } from "../world/materials";
import { World } from "../world/world";
import { Simulation } from "./simulation";

type Box = (x: number, y: number, w: number, h: number, material: number) => void;

function land(draw: (box: Box) => void) {
    const world = new World(320, 200);
    const box: Box = (x, y, w, h, material) => {
        for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) world.set(i, j, cell(material, 0x808080));
    };
    draw(box);
    const layout = new Layout(world);
    const sim = new Simulation(world, layout);
    sim.clock.year = 0.5;
    const edit = (change: (box: Box) => void) => {
        change(box);
        layout.update();
        sim.worldChanged();
    };
    return { sim, edit };
}

function run(sim: Simulation, seconds: number, hour: number, each = () => {}): void {
    for (let t = 0; t < seconds; t += 0.1) {
        sim.clock.hour = hour;
        sim.clock.year = 0.5;
        sim.weather = 0;
        sim.update(0.1);
        each();
    }
}

const meadow = (box: Box) => {
    box(40, 40, 48, 32, M.Grass);
    for (let x = 42; x < 86; x += 5) for (let y = 42; y < 70; y += 6) box(x, y, 2, 1, M.Flower);
    box(40, 38, 48, 2, M.Hedge);
};
const forest = (box: Box) => {
    box(100, 30, 72, 60, M.Grass);
    for (let x = 102; x < 168; x += 5) for (let y = 32; y < 88; y += 5) box(x, y, 3, 3, M.Tree);
};

it("brings nothing to bare grass or a handful of trees", () => {
    const { sim } = land((box) => (box(20, 20, 200, 120, M.Grass), box(40, 40, 10, 10, M.Tree)));
    run(sim, 300, 7);
    expect(sim.wilds.animals).toHaveLength(0);
});

it("lets a meadow settle before a pair of rabbits comes, which then breed up to what it can hold", () => {
    const { sim } = land(meadow);
    run(sim, 35, 7);
    expect(sim.wilds.count("rabbit")).toBe(0);
    for (let k = 0; k < 40 && !sim.wilds.count("rabbit"); k++) run(sim, 5, 7);
    expect(sim.wilds.count("rabbit")).toBe(2);
    run(sim, 500, 7);
    const many = sim.wilds.count("rabbit");
    expect(many).toBeGreaterThan(4);
    expect(many).toBeLessThanOrEqual(10);
});

it("loses the rabbits when a road goes through their meadow", () => {
    const { sim, edit } = land(meadow);
    sim.wilds.stock();
    expect(sim.wilds.count("rabbit")).toBeGreaterThan(4);
    edit((box) => {
        for (let x = 44; x < 88; x += 16) box(x, 40, 3, 32, M.Road);
    });
    expect(sim.wilds.count("rabbit")).toBe(0);
    run(sim, 10, 7);
    expect(sim.wilds.animals).toHaveLength(0);
});

it("keeps deer to quiet woods, and on ground they can stand on", () => {
    const { sim } = land(forest);
    sim.wilds.stock();
    expect(sim.wilds.count("deer")).toBeGreaterThan(1);
    let out = 0;
    run(sim, 60, 7, () => {
        for (const a of sim.wilds.animals) {
            if (a.indoors) continue;
            out++;
            expect([M.Grass, M.Tree]).toContain(sim.world.at(Math.floor(a.x), Math.floor(a.y)));
        }
    });
    expect(out).toBeGreaterThan(100);
    const busy = land((box) => (forest(box), box(110, 0, 3, 200, M.Road), box(134, 0, 3, 200, M.Road), box(158, 0, 3, 200, M.Road)));
    busy.sim.wilds.stock();
    expect(busy.sim.wilds.count("deer")).toBe(0);
});

it("sends a fox only where there are rabbits, and by night", () => {
    const alone = land(forest);
    alone.sim.wilds.stock();
    expect(alone.sim.wilds.count("fox")).toBe(0);
    const { sim } = land((box) => (forest(box), meadow(box)));
    sim.wilds.stock();
    expect(sim.wilds.count("fox")).toBeGreaterThan(0);
    const fox = sim.wilds.animals.find((a) => a.kind === "fox")!;
    run(sim, 20, 12);
    expect(fox.indoors).toBe(true);
    let seen = false;
    run(sim, 60, 23, () => (seen ||= !fox.indoors));
    expect(seen).toBe(true);
});

it("makes deer bolt from building work", () => {
    const { sim } = land(forest);
    sim.wilds.stock();
    run(sim, 20, 7);
    const deer = sim.wilds.animals.find((a) => a.kind === "deer" && !a.indoors)!;
    const from = { x: deer.x, y: deer.y };
    sim.dust(Math.floor(deer.y) * 320 + Math.floor(deer.x) + 2);
    expect(deer.fright).toBeGreaterThan(0);
    run(sim, 1.5, 7);
    expect(Math.hypot(deer.x - from.x, deer.y - from.y)).toBeGreaterThan(3);
});

it("shares the rabbits out between foxes, however many woods there are", () => {
    const { sim } = land((box) => {
        meadow(box);
        for (let k = 0; k < 6; k++) box(100 + (k % 3) * 30, 30 + (k > 2 ? 40 : 0), 20, 20, M.Tree);
    });
    sim.worldChanged();
    sim.warmUp();
    expect(sim.wilds.count("rabbit")).toBeGreaterThanOrEqual(4);
    expect(sim.wilds.count("fox")).toBeGreaterThan(0);
    expect(sim.wilds.count("fox") * 4).toBeLessThanOrEqual(sim.wilds.count("rabbit"));
});

it("counts deer grazing beside a wood as living in it", () => {
    const { sim } = land(forest);
    sim.worldChanged();
    sim.warmUp();
    const wood = sim.habitat.woods[0];
    expect(sim.wilds.count("deer")).toBeGreaterThan(0);
    expect(sim.wilds.living("deer", wood.plots)).toBe(sim.wilds.count("deer"));
});
