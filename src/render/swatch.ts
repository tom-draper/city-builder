import { Layout } from "../world/layout";
import { T } from "../world/tiles";
import { World } from "../world/world";
import { Painter } from "./painter";

type Stamp = [x: number, y: number, w: number, h: number];

const STAMPS: Record<number, Stamp> = {
    [T.House]: [2, 2, 2, 2],
    [T.Flats]: [2, 1, 3, 4],
    [T.Shop]: [1, 1, 4, 3],
    [T.Farm]: [1, 1, 4, 3],
    [T.Fishing]: [2, 1, 2, 2],
    [T.Hedge]: [0, 2, 6, 1],
    [T.Fence]: [0, 2, 6, 1],
    [T.Road]: [0, 2, 6, 2],
    [T.Runway]: [0, 1, 6, 3],
    [T.Path]: [0, 2, 6, 1],
};

/** Paints a small sample of a tile with the real painter, so the palette always matches the map. */
export function paintSwatch(target: HTMLCanvasElement, type: number, year: number): void {
    const world = new World(6, 6);
    const stamp = STAMPS[type];
    world.rect(0, 0, 6, 6, stamp ? T.Grass : type);
    if (type === T.Fishing) world.rect(0, 3, 6, 3, T.Water);
    if (stamp) world.rect(...stamp, type);
    const layout = new Layout(world);
    const painter = new Painter(world, layout);
    painter.paintAll(year);
    const ctx = target.getContext("2d")!;
    const size = target.width;
    const centre = stamp ? [(stamp[0] + stamp[2] / 2) * 8, (stamp[1] + stamp[3] / 2) * 8] : [24, 24];
    const at = (c: number) => Math.round(Math.max(0, Math.min(48 - size, c - size / 2)));
    ctx.drawImage(painter.canvas, at(centre[0]), at(centre[1]), size, size, 0, 0, size, size);
}
