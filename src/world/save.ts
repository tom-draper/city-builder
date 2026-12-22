import { materialOf } from "./cell";
import { MATERIALS } from "./materials";

export type SaveData = {
    version: 2;
    w: number;
    h: number;
    /** Every distinct cell value in the drawing. */
    colours: number[];
    /** Run-length encoded positions in `colours`: index, count, index, count... */
    runs: number[];
    hour: number;
    year: number;
    /** How many people live there. Older saves leave it out. */
    people?: number;
    /** How many of each kind of animal live there. Older saves leave it out. */
    wild?: Record<string, number>;
};

const KEY = "city-builder/pixels";

export function encodeRuns(cells: ArrayLike<number>): { colours: number[]; runs: number[] } {
    const index = new Map<number, number>();
    const runs: number[] = [];
    for (let i = 0; i < cells.length; ) {
        let n = 1;
        while (i + n < cells.length && cells[i + n] === cells[i]) n++;
        if (!index.has(cells[i])) index.set(cells[i], index.size);
        runs.push(index.get(cells[i])!, n);
        i += n;
    }
    return { colours: [...index.keys()], runs };
}

export function decodeRuns(colours: number[], runs: number[], length: number): Uint32Array | null {
    const valid = (c: number) => Number.isInteger(c) && c >= 0 && c <= 0xffffffff && materialOf(c) < MATERIALS;
    if (!colours.every(valid)) return null;
    const cells = new Uint32Array(length);
    let at = 0;
    for (let i = 0; i < runs.length; i += 2) {
        const colour = colours[runs[i]];
        const n = runs[i + 1];
        if (colour === undefined || !Number.isInteger(n) || n < 1 || at + n > length) return null;
        cells.fill(colour, at, at + n);
        at += n;
    }
    return at === length ? cells : null;
}

/** Validates untrusted JSON, from storage or an opened file. */
export function parseSave(text: string, w: number, h: number): { cells: Uint32Array; hour: number; year: number; people: number; wild?: Record<string, number> } | null {
    try {
        const data = JSON.parse(text) as SaveData;
        if (data?.version !== 2 || data.w !== w || data.h !== h || !Array.isArray(data.runs) || !Array.isArray(data.colours)) return null;
        const cells = decodeRuns(data.colours, data.runs, w * h);
        if (!cells) return null;
        const wrap = (v: unknown, max: number, fallback: number) =>
            typeof v === "number" && Number.isFinite(v) && v >= 0 ? v % max : fallback;
        const wild = data.wild && typeof data.wild === "object" ? Object.fromEntries(Object.entries(data.wild).map(([kind, n]) => [kind, Math.floor(wrap(n, 1000, 0))])) : undefined;
        return { cells, hour: wrap(data.hour, 24, 9), year: wrap(data.year, 4, 1.5), people: wrap(data.people, 1e6, Infinity), wild };
    } catch {
        return null;
    }
}

export function serialise(w: number, h: number, cells: Uint32Array, hour: number, year: number, people: number, wild?: Record<string, number>): string {
    const data: SaveData = { version: 2, w, h, ...encodeRuns(cells), hour, year, people, wild };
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
