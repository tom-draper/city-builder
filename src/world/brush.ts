import type { World } from "./world";

export type Point = { x: number; y: number };

/** Top-left tile of a square brush centred on a tile. */
export function brushOrigin(p: Point, size: number): Point {
    const offset = Math.floor((size - 1) / 2);
    return { x: p.x - offset, y: p.y - offset };
}

/** Tiles covered by dragging a square brush in a straight line, with no gaps. */
export function strokeTiles(world: World, from: Point, to: Point, size: number): Set<number> {
    const out = new Set<number>();
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
    for (let s = 0; s <= steps; s++) {
        const p = {
            x: Math.round(from.x + ((to.x - from.x) * s) / steps),
            y: Math.round(from.y + ((to.y - from.y) * s) / steps),
        };
        const o = brushOrigin(p, size);
        for (let y = o.y; y < o.y + size; y++) {
            for (let x = o.x; x < o.x + size; x++) {
                if (world.inside(x, y)) out.add(y * world.w + x);
            }
        }
    }
    return out;
}

export function rectTiles(world: World, a: Point, b: Point): Set<number> {
    const out = new Set<number>();
    const x1 = Math.min(world.w - 1, Math.max(a.x, b.x));
    const y1 = Math.min(world.h - 1, Math.max(a.y, b.y));
    for (let y = Math.max(0, Math.min(a.y, b.y)); y <= y1; y++) {
        for (let x = Math.max(0, Math.min(a.x, b.x)); x <= x1; x++) out.add(y * world.w + x);
    }
    return out;
}

/** The connected region of same-type tiles. Uses an explicit stack, so any map size is safe. */
export function fillTiles(world: World, start: Point): Set<number> {
    const out = new Set<number>();
    if (!world.inside(start.x, start.y)) return out;
    const { w, h, tiles } = world;
    const first = start.y * w + start.x;
    const target = tiles[first];
    const stack = [first];
    out.add(first);
    const visit = (i: number) => {
        if (tiles[i] === target && !out.has(i)) {
            out.add(i);
            stack.push(i);
        }
    };
    while (stack.length > 0) {
        const i = stack.pop()!;
        const x = i % w;
        if (x > 0) visit(i - 1);
        if (x < w - 1) visit(i + 1);
        if (i >= w) visit(i - w);
        if (i < w * (h - 1)) visit(i + w);
    }
    return out;
}
