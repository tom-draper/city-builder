import { type Cell, EMPTY, materialOf } from "./cell";
import { OFF_MAP } from "./materials";

export const WORLD_W = 320;
export const WORLD_H = 200;

export class World {
    readonly cells: Uint32Array;
    /** Just the material of each cell, kept in step for the simulation. */
    readonly tiles: Uint8Array;
    /** Bumped on every change, so derived data knows when it is stale. */
    revision = 0;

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
    }

    set(x: number, y: number, c: Cell): void {
        if (this.inside(x, y)) this.setIndex(y * this.w + x, c);
    }

    load(cells: ArrayLike<Cell>): void {
        this.cells.set(cells);
        for (let i = 0; i < this.cells.length; i++) this.tiles[i] = materialOf(this.cells[i]);
        this.revision++;
    }

    clear(): void {
        this.cells.fill(EMPTY);
        this.tiles.fill(0);
        this.revision++;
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
