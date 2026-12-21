import { OFF_MAP, T } from "./tiles";

export const WORLD_W = 192;
export const WORLD_H = 120;

export class World {
    readonly tiles: Uint8Array;
    /** Bumped on every change, so derived data knows when it is stale. */
    revision = 0;

    constructor(readonly w = WORLD_W, readonly h = WORLD_H) {
        this.tiles = new Uint8Array(w * h);
    }

    inside(x: number, y: number): boolean {
        return x >= 0 && y >= 0 && x < this.w && y < this.h;
    }

    at(x: number, y: number): number {
        return this.inside(x, y) ? this.tiles[y * this.w + x] : OFF_MAP;
    }

    setIndex(i: number, type: number): void {
        if (this.tiles[i] === type) return;
        this.tiles[i] = type;
        this.revision++;
    }

    set(x: number, y: number, type: number): void {
        if (this.inside(x, y)) this.setIndex(y * this.w + x, type);
    }

    rect(x: number, y: number, w: number, h: number, type: number): void {
        for (let ty = y; ty < y + h; ty++) {
            for (let tx = x; tx < x + w; tx++) this.set(tx, ty, type);
        }
    }

    load(tiles: ArrayLike<number>): void {
        this.tiles.set(tiles);
        this.revision++;
    }

    clear(): void {
        this.tiles.fill(T.Empty);
        this.revision++;
    }

    neighbourIs(x: number, y: number, type: number): boolean {
        return (
            this.at(x + 1, y) === type ||
            this.at(x - 1, y) === type ||
            this.at(x, y + 1) === type ||
            this.at(x, y - 1) === type
        );
    }

    count(type: number): number {
        let n = 0;
        for (const t of this.tiles) if (t === type) n++;
        return n;
    }
}
