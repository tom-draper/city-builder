import { TILE_TYPES } from "./tiles";

export type SaveData = {
    version: 1;
    w: number;
    h: number;
    /** Run-length encoded tiles: type, count, type, count... */
    runs: number[];
    hour: number;
    year: number;
};

const KEY = "city-builder/save";

export function encodeRuns(tiles: ArrayLike<number>): number[] {
    const runs: number[] = [];
    for (let i = 0; i < tiles.length; ) {
        let n = 1;
        while (i + n < tiles.length && tiles[i + n] === tiles[i]) n++;
        runs.push(tiles[i], n);
        i += n;
    }
    return runs;
}

export function decodeRuns(runs: number[], length: number): Uint8Array | null {
    const tiles = new Uint8Array(length);
    let at = 0;
    for (let i = 0; i < runs.length; i += 2) {
        const [type, n] = [runs[i], runs[i + 1]];
        if (!Number.isInteger(type) || type < 0 || type >= TILE_TYPES) return null;
        if (!Number.isInteger(n) || n < 1 || at + n > length) return null;
        tiles.fill(type, at, at + n);
        at += n;
    }
    return at === length ? tiles : null;
}

/** Validates untrusted JSON, from storage or an opened file. */
export function parseSave(text: string, w: number, h: number): { tiles: Uint8Array; hour: number; year: number } | null {
    try {
        const data = JSON.parse(text) as SaveData;
        if (data?.version !== 1 || data.w !== w || data.h !== h || !Array.isArray(data.runs)) return null;
        const tiles = decodeRuns(data.runs, w * h);
        if (!tiles) return null;
        const wrap = (v: unknown, max: number, fallback: number) =>
            typeof v === "number" && Number.isFinite(v) && v >= 0 ? v % max : fallback;
        return { tiles, hour: wrap(data.hour, 24, 9), year: wrap(data.year, 4, 0.5) };
    } catch {
        return null;
    }
}

export function serialise(w: number, h: number, tiles: Uint8Array, hour: number, year: number): string {
    const data: SaveData = { version: 1, w, h, runs: encodeRuns(tiles), hour, year };
    return JSON.stringify(data);
}

export function readStorage(): string | null {
    try {
        return localStorage.getItem(KEY);
    } catch {
        return null;
    }
}

/** Returns false when the browser refuses storage, such as in some private windows. */
export function writeStorage(text: string): boolean {
    try {
        localStorage.setItem(KEY, text);
        return true;
    } catch {
        return false;
    }
}
