/** Colours are packed for direct writes into little-endian canvas image data. */
export function rgb(r: number, g: number, b: number): number {
    return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function hex(value: string): number {
    const n = parseInt(value.slice(1), 16);
    return rgb(n >> 16, (n >> 8) & 255, n & 255);
}

export function mix(a: number, b: number, t: number): number {
    const c = (shift: number) => {
        const from = (a >> shift) & 255;
        return Math.round(from + (((b >> shift) & 255) - from) * t);
    };
    return rgb(c(0), c(8), c(16));
}

export function shade(c: number, f: number): number {
    const s = (shift: number) => Math.min(255, Math.round(((c >> shift) & 255) * f));
    return rgb(s(0), s(8), s(16));
}

export function css(c: number): string {
    return `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`;
}
