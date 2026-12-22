import { expect, it } from "vitest";
import { cell } from "./cell";
import { Habitat } from "./habitat";
import { Layout } from "./layout";
import { M } from "./materials";
import { World } from "./world";

function land(draw: (box: (x: number, y: number, w: number, h: number, material: number) => void) => void): Habitat {
    const world = new World(320, 200);
    draw((x, y, w, h, material) => {
        for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) world.set(i, j, cell(material, 0x808080));
    });
    const habitat = new Habitat(world, new Layout(world));
    habitat.update();
    return habitat;
}

it("reads trees standing near each other as one wood, and only the far side of it as quiet", () => {
    const draw = (box: (x: number, y: number, w: number, h: number, m: number) => void) => {
        box(80, 40, 80, 48, M.Grass);
        for (let x = 82; x < 158; x += 6) for (let y = 42; y < 86; y += 6) box(x, y, 3, 3, M.Tree);
    };
    const calm = land(draw);
    expect(calm.woods).toHaveLength(1);
    expect(calm.woods[0].quiet).toBe(calm.woods[0].trees);
    const busy = land((box) => (draw(box), box(78, 0, 2, 200, M.Road)));
    expect(busy.woods[0].quiet).toBeLessThan(calm.woods[0].quiet);
    expect(busy.woods[0].quiet).toBeGreaterThan(0);
});

it("tells a green, planted pond from a bare one, and a lake from both", () => {
    const bare = land((box) => box(40, 40, 12, 12, M.Water));
    expect(bare.ponds[0]).toMatchObject({ green: 0, planted: 0 });
    const lush = land((box) => (box(32, 32, 28, 28, M.Grass), box(38, 38, 4, 14, M.Hedge), box(40, 40, 12, 12, M.Water)));
    expect(lush.ponds[0].green).toBe(1);
    expect(lush.ponds[0].planted).toBeGreaterThan(0.2);
    const lake = land((box) => (box(0, 90, 50, 5, M.Sand), box(0, 95, 50, 50, M.Water)));
    expect(lake.ponds).toHaveLength(0);
    expect(lake.beach).toBe(50);
});
