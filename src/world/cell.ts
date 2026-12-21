import { hash } from "./random";

/** One drawn pixel: its material in the top byte and its colour, 0xRRGGBB, in the rest. */
export type Cell = number;

export const EMPTY: Cell = 0;

export function cell(material: number, colour: number): Cell {
    return ((material << 24) | (colour & 0xffffff)) >>> 0;
}

export function materialOf(c: Cell): number {
    return c >>> 24;
}

export function colourOf(c: Cell): number {
    return c & 0xffffff;
}

export function parseColour(value: string): number {
    return parseInt(value.slice(1), 16);
}

export function formatColour(colour: number): string {
    return `#${colour.toString(16).padStart(6, "0")}`;
}

export function brighten(colour: number, f: number): number {
    const c = (shift: number) => Math.min(255, Math.round(((colour >> shift) & 255) * f)) << shift;
    return c(16) | c(8) | c(0);
}

const SPECKLE = [0.92, 0.96, 1, 1, 1.04, 1.08];

/** A slightly lighter or darker version of a colour, always the same for the same place. */
export function speckle(c: Cell, x: number, y: number): Cell {
    if (c === EMPTY) return c;
    return cell(materialOf(c), brighten(colourOf(c), SPECKLE[Math.floor(hash(x, y, 7) * SPECKLE.length)]));
}

/** Whether two pixels match closely enough to be filled together, allowing for speckle. */
export function similar(a: Cell, b: Cell): boolean {
    if (a === b) return true;
    if (materialOf(a) !== materialOf(b)) return false;
    for (const shift of [16, 8, 0]) {
        const p = (a >> shift) & 255;
        const q = (b >> shift) & 255;
        if (Math.abs(p - q) > Math.max(p, q) * 0.16 + 2) return false;
    }
    return true;
}
