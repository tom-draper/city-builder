import { type Cell, EMPTY } from "./cell";
import type { Point } from "./brush";
import type { World } from "./world";

/** A copied piece of the drawing. Empty pixels are see-through when it is placed. */
export type Stamp = { w: number; h: number; cells: Uint32Array };

export function copyStamp(world: World, a: Point, b: Point): Stamp | null {
    const x0 = Math.max(0, Math.min(a.x, b.x));
    const y0 = Math.max(0, Math.min(a.y, b.y));
    const w = Math.min(world.w - 1, Math.max(a.x, b.x)) - x0 + 1;
    const h = Math.min(world.h - 1, Math.max(a.y, b.y)) - y0 + 1;
    if (w < 1 || h < 1) return null;
    const cells = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) cells[y * w + x] = world.cells[(y0 + y) * world.w + x0 + x];
    }
    return { w, h, cells };
}

export function flipStamp(s: Stamp): Stamp {
    return { ...s, cells: s.cells.map((_, i) => s.cells[((i / s.w) | 0) * s.w + s.w - 1 - (i % s.w)]) };
}

/** Top-left corner of a stamp held by its middle. */
export function stampOrigin(s: Stamp, p: Point): Point {
    return { x: p.x - (s.w >> 1), y: p.y - (s.h >> 1) };
}

export function stampCells(world: World, s: Stamp, origin: Point): Map<number, Cell> {
    const out = new Map<number, Cell>();
    s.cells.forEach((c, i) => {
        const x = origin.x + (i % s.w);
        const y = origin.y + ((i / s.w) | 0);
        if (c !== EMPTY && world.inside(x, y)) out.set(y * world.w + x, c);
    });
    return out;
}
