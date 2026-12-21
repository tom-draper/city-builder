import type { Building } from "../world/layout";
import { T } from "../world/tiles";
import { hex, shade } from "./colour";

export type Rect = { x: number; y: number; w: number; h: number };
type Facade = { wallTop: number; windows: Rect[]; mask: Uint8Array };

/** How far each building's shadow reaches, in pixels. */
export const HEIGHT: Record<number, number> = {
    [T.House]: 3,
    [T.Flats]: 8,
    [T.Shop]: 4,
    [T.Farm]: 4,
    [T.Fishing]: 2,
};

const facades = new Map<string, Facade>();

/** Wall and window positions, shared by the painter and the night lighting. */
export function facade(type: number, tilesW: number, tilesH: number): Facade {
    const key = `${type}:${tilesW}:${tilesH}`;
    const known = facades.get(key);
    if (known) return known;
    const W = tilesW * 8;
    const H = tilesH * 8;
    const windows: Rect[] = [];
    let wallTop = H - (tilesH > 1 ? 5 : 4);
    if (type === T.Flats) {
        wallTop = Math.max(3, Math.round(H * 0.36));
        for (let y = wallTop + 1; y + 1 < H - 3; y += 3) {
            for (let x = 2; x + 1 < W - 1; x += 3) windows.push({ x, y, w: 2, h: 2 });
        }
    } else if (type === T.Shop) {
        wallTop = H - (tilesH > 1 ? 6 : 5);
        for (let x = 2; x + 1 < W - 1; x += 4) windows.push({ x, y: H - 4, w: Math.min(3, W - 2 - x), h: 2 });
    } else {
        const door = W / 2 - 1;
        const h = tilesH > 1 ? 2 : 1;
        for (let x = 2; x + 1 < W - 1; x += 5) {
            if (x + 1 >= door && x <= door + 1) continue;
            windows.push({ x, y: H - 2 - h, w: 2, h });
        }
    }
    const mask = new Uint8Array(W * H);
    for (const r of windows) {
        for (let y = r.y; y < r.y + r.h; y++) mask.fill(1, y * W + r.x, y * W + r.x + r.w);
    }
    const made = { wallTop, windows, mask };
    facades.set(key, made);
    return made;
}

const HOUSE_ROOFS = ["#b5533c", "#a3423a", "#8a4b3a", "#c0744a", "#5f6b7a", "#7a5548"].map(hex);
const HOUSE_WALLS = ["#f3e6cf", "#e9d3b4", "#ffffff", "#d9e2e4", "#f0c9a8"].map(hex);
const FLAT_WALLS = ["#c9bfb1", "#b9705a", "#a9b8c2", "#d8cda8", "#8f9aa8"].map(hex);
const AWNINGS = ["#e2483d", "#2f7fd1", "#2f9e63", "#e79a2b", "#a64fb0"].map(hex);
const GLASS = hex("#5c86a8");
const GLASS_LIGHT = hex("#8fb6cf");
const DOOR = hex("#6b4027");
const WHITE = hex("#f7f4ea");
const GREY = hex("#aeb4b8");

/**
 * Colour of one building pixel, or 0 where the plot shows ground instead.
 * Negative results are roof pixels, which can hold snow.
 */
export function buildingPixel(b: Building, x: number, y: number): number {
    const W = b.w * 8;
    const H = b.h * 8;
    if (x === 0 || x === W - 1 || y === H - 1) return 0;
    const f = facade(b.type, b.w, b.h);
    const pick = (list: number[]) => list[Math.floor(b.seed * 997) % list.length];
    const pickWall = (list: number[]) => list[Math.floor(b.seed * 7919) % list.length];
    const left = x === 1;
    const right = x === W - 2;
    const wall = y >= f.wallTop;
    const isWindow = f.mask[y * W + x] === 1;
    const door = x >= W / 2 - 1 && x <= W / 2 && y >= H - 4;

    if (b.type === T.House || b.type === T.Farm || b.type === T.Fishing) {
        const barn = b.type === T.Farm;
        const hut = b.type === T.Fishing;
        if (wall) {
            const base = barn ? hex("#b23a31") : hut ? hex("#a87b4f") : pickWall(HOUSE_WALLS);
            if (barn && x >= W / 2 - 3 && x <= W / 2 + 2) {
                const edge = x === W / 2 - 3 || x === W / 2 + 2 || y === f.wallTop + 1;
                return edge ? WHITE : hex("#7d2822");
            }
            if (isWindow) return y === f.windows[0]?.y ? GLASS : GLASS_LIGHT;
            if (door) return DOOR;
            if (y === f.wallTop) return shade(base, 0.72);
            return shade(base, right ? 0.84 : hut && y % 2 ? 0.9 : 1);
        }
        const roof = barn ? hex("#6d5f59") : hut ? hex("#3f8a8c") : pick(HOUSE_ROOFS);
        // Chimney on the lit side, drawn before the roof tiles.
        if (b.type === T.House && b.w * b.h > 1 && x >= 3 && x <= 4 && y <= 2) return y === 0 ? hex("#4a3a35") : hex("#94604d");
        const ridge = Math.floor(f.wallTop / 2);
        let light = y < ridge ? 1.12 : y === ridge ? 1.32 : 0.9;
        if (left || right) light *= 0.82;
        else if (y !== ridge && (y - ridge) % 2 === 0 && (x + (y >> 1)) % 3 === 0) light *= 0.88;
        return -shade(roof, light);
    }

    if (b.type === T.Flats) {
        const base = pickWall(FLAT_WALLS);
        if (wall) {
            if (isWindow) return (x + y) % 3 === 0 ? GLASS_LIGHT : GLASS;
            if (door && y >= H - 3) return hex("#3b4654");
            if (y === f.wallTop) return shade(base, 1.18);
            return shade(base, right ? 0.76 : left ? 1.08 : 0.96);
        }
        if (y === 0 || left || right) return -shade(base, 1.12);
        // Plant room and its shadow, for some rooftop clutter.
        const px = W > 12 ? 4 : 3;
        if (x >= px && x < px + 4 && y >= 2 && y < Math.min(6, f.wallTop - 1)) return -(y === 2 ? hex("#dfe3e4") : hex("#9ba3a8"));
        if (x >= px + 1 && x < px + 6 && y >= 3 && y < Math.min(7, f.wallTop)) return -shade(base, 0.6);
        return -shade(base, 0.8);
    }

    // Shop
    const awning = pick(AWNINGS);
    if (wall) {
        if (y <= f.wallTop + 1 && b.h > 1) return (x >> 1) % 2 ? shade(awning, y === f.wallTop ? 1.1 : 0.9) : WHITE;
        if (y === f.wallTop) return awning;
        if (isWindow) return door ? hex("#3b4654") : y === H - 4 ? GLASS_LIGHT : GLASS;
        return hex("#8a8f94");
    }
    if (y === 0 || left || right) return -hex("#d7dbdc");
    if (b.w > 2 && b.h > 1 && y >= f.wallTop - 4 && y < f.wallTop - 1 && x >= W / 2 - 6 && x < W / 2 + 6) {
        return (y === f.wallTop - 3 && x % 2 === 0 && x > W / 2 - 6 && x < W / 2 + 5) ? WHITE : awning;
    }
    const ux = (x - 4) % 10;
    if (x > 3 && ux < 4 && y >= 3 && y < 6 && y < f.wallTop - 5) return -(y === 3 ? hex("#e8ecee") : ux === 1 || ux === 2 ? hex("#6f7b83") : GREY);
    return -hex("#b4babd");
}
