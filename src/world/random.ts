/** Stable pseudo-random value in [0, 1) for a coordinate, so art never flickers between repaints. */
export function hash(x: number, y: number, salt = 0): number {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt + 1, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = Math.imul(h ^ (h >>> 16), 2246822519);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
export function noise(x: number, y: number, salt = 0): number {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const top = hash(x0, y0, salt) * (1 - u) + hash(x0 + 1, y0, salt) * u;
    const bottom = hash(x0, y0 + 1, salt) * (1 - u) + hash(x0 + 1, y0 + 1, salt) * u;
    return top * (1 - v) + bottom * v;
}

export function fractalNoise(x: number, y: number, salt: number): number {
    return noise(x, y, salt) * 0.6 + noise(x * 2.1, y * 2.1, salt + 1) * 0.28 + noise(x * 4.3, y * 4.3, salt + 2) * 0.12;
}

export function pick<V>(items: ArrayLike<V>): V | undefined {
    return items[Math.floor(Math.random() * items.length)];
}

export function between(min: number, max: number): number {
    return min + Math.random() * (max - min);
}
