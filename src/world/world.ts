import { type Cell, EMPTY, materialOf } from "./cell";
import { OFF_MAP } from "./materials";

export type Box = { x0: number; y0: number; x1: number; y1: number };

export const WORLD_W = 320;
export const WORLD_H = 200;

export class World {
    readonly cells: Uint32Array;
    /** Just the material of each cell, kept in step for the simulation. */
    readonly tiles: Uint8Array;
    /** Bumped on every change, so derived data knows when it is stale. */
    revision = 0;
    /** The box around every cell changed since `takeChanged`, or null if none were. */
    private changed: Box | null = null;

    constructor(readonly w = WORLD_W, readonly h = WORLD_H) {
        this.cells = new Uint32Array(w * h);
        this.tiles = new Uint8Array(w * h);
    }

    inside(x: number, y: number): boolean {
        return x >= 0 && y >= 0 && x < this.w && y < this.h;
    }

    /** The material at a position. */
    at(x: number, y: number): number {
        return this.inside(x, y) ? this.tiles[y * this.w + x] : OFF_MAP;
    }

    setIndex(i: number, c: Cell): void {
        if (this.cells[i] === c) return;
        this.cells[i] = c;
        this.tiles[i] = materialOf(c);
        this.revision++;
        const x = i % this.w;
        const y = (i - x) / this.w;
        const b = this.changed;
        if (!b) this.changed = { x0: x, y0: y, x1: x, y1: y };
        else {
            if (x < b.x0) b.x0 = x;
            if (x > b.x1) b.x1 = x;
            if (y < b.y0) b.y0 = y;
            if (y > b.y1) b.y1 = y;
        }
    }

    /** Hands over the box of changed cells, inclusive, and starts a new one. */
    takeChanged(): Box | null {
        const b = this.changed;
        this.changed = null;
        return b;
    }

    private changedAll(): void {
        this.revision++;
        this.changed = { x0: 0, y0: 0, x1: this.w - 1, y1: this.h - 1 };
    }

    set(x: number, y: number, c: Cell): void {
        if (this.inside(x, y)) this.setIndex(y * this.w + x, c);
    }

    load(cells: ArrayLike<Cell>): void {
        this.cells.set(cells);
        for (let i = 0; i < this.cells.length; i++) this.tiles[i] = materialOf(this.cells[i]);
        this.changedAll();
    }

    clear(): void {
        this.cells.fill(EMPTY);
        this.tiles.fill(0);
        this.changedAll();
    }

    neighbourIs(x: number, y: number, material: number): boolean {
        return (
            this.at(x + 1, y) === material ||
            this.at(x - 1, y) === material ||
            this.at(x, y + 1) === material ||
            this.at(x, y - 1) === material
        );
    }
}
