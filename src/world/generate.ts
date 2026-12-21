import { fractalNoise, hash } from "./random";
import { T } from "./tiles";
import { World } from "./world";

/** A random landscape of coast, meadow and woodland, ready to build on. */
export function generateLandscape(w: number, h: number, seed: number): Uint8Array {
    const world = new World(w, h);
    const angle = hash(seed, 1, 5) * Math.PI * 2;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const slope = ((x / w - 0.5) * Math.cos(angle) + (y / h - 0.5) * Math.sin(angle)) * 0.55;
            world.set(x, y, terrain(x, y, seed, fractalNoise(x / 30, y / 30, seed) + slope + 0.08));
        }
    }
    return world.tiles;
}

function terrain(x: number, y: number, seed: number, height: number): number {
    if (height < 0.4) return T.Water;
    if (height < 0.445) return T.Sand;
    const wood = fractalNoise(x / 17, y / 17, seed + 50);
    return wood > 0.57 && height > 0.48 ? T.Forest : T.Grass;
}

type Block = "houses" | "centre" | "park";

/** The seaside town that greets first-time visitors. */
export function generateTown(w: number, h: number): Uint8Array {
    const world = new World(w, h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const shore = (x / w) * 0.75 + (1 - y / h) * 0.75;
            world.set(x, y, terrain(x, y, 12, 0.1 + shore * 0.62 + (fractalNoise(x / 22, y / 22, 12) - 0.5) * 0.42));
        }
    }

    const across = [28, 50, 72];
    const down = [54, 76, 98, 120, 142];
    const plan: Block[][] = [
        ["houses", "houses", "park", "houses"],
        ["houses", "centre", "centre", "houses"],
    ];
    plan.forEach((row, r) => {
        row.forEach((kind, c) => block(world, down[c] + 2, across[r] + 2, down[c + 1] - down[c] - 2, across[r + 1] - across[r] - 2, kind, r * 8 + c));
    });

    // Streets, then the roads that lead out of town.
    for (const y of across) world.rect(down[0], y, down[4] - down[0] + 2, 2, T.Road);
    for (const x of down) world.rect(x, across[0], 2, across[2] - across[0] + 2, T.Road);
    world.rect(0, across[1], w, 2, T.Road);
    world.rect(down[2], 0, 2, h, T.Road);
    world.rect(down[4], across[2], w - down[4], 2, T.Road);

    // Lakeside row south of town.
    for (let x = down[2] + 5; x < down[4] - 2; x += 5) {
        for (const y of [across[2] + 4]) if (dry(world, x - 1, y - 1, 5, 5)) house(world, x, y, hash(x, y, 7));
    }

    farm(world, 152, 54);
    airport(world, 146, 14);
    harbour(world);
    return world.tiles;
}

function dry(world: World, x: number, y: number, w: number, h: number): boolean {
    for (let ty = y; ty < y + h; ty++) {
        for (let tx = x; tx < x + w; tx++) {
            const t = world.at(tx, ty);
            if (t !== T.Grass && t !== T.Forest) return false;
        }
    }
    return true;
}

function house(world: World, x: number, y: number, r: number): void {
    world.rect(x - 1, y - 1, 5, 4, T.Grass);
    world.rect(x, y, r < 0.45 ? 3 : 2, 2, T.House);
}

function block(world: World, x: number, y: number, w: number, h: number, kind: Block, seed: number): void {
    world.rect(x, y, w, h, T.Path);
    world.rect(x + 1, y + 1, w - 2, h - 2, kind === "centre" ? T.Path : T.Grass);
    if (kind === "houses") {
        const rows = [y + 1, y + 7, y + h - 9, y + h - 3];
        rows.forEach((ry, r) => {
            for (let k = 0; k < 4; k++) {
                const hx = x + 2 + k * 4 + (k > 1 ? 1 : 0);
                house(world, hx, ry + (r === 0 ? 1 : 0), hash(hx, ry, seed));
                if (hash(hx, ry, seed + 9) < 0.3) world.set(hx + 1, ry + 3, T.Forest);
            }
        });
        world.rect(x + 1, y + 5, w - 2, 1, T.Hedge);
        world.rect(x + 1, y + h - 5, w - 2, 1, T.Hedge);
        world.rect(x + 9, y, 1, h, T.Path);
        world.rect(x, y + 10, w, 1, T.Path);
    } else if (kind === "park") {
        for (let ty = y + 2; ty < y + h - 2; ty++) {
            for (let tx = x + 2; tx < x + w - 2; tx++) {
                const pond = Math.hypot((tx - x - 13) / 4.4, (ty - y - 13) / 3.4);
                if (pond < 1) world.set(tx, ty, T.Water);
                else if (pond > 1.5 && fractalNoise(tx / 5, ty / 5, 77) > 0.6) world.set(tx, ty, T.Forest);
            }
        }
        for (let k = 0; k < h; k++) world.set(x + 5 + Math.round(Math.sin(k / 4) * 2), y + k, T.Path);
        for (let k = 0; k < h - 1; k++) {
            const a = x + 5 + Math.round(Math.sin(k / 4) * 2);
            const b = x + 5 + Math.round(Math.sin((k + 1) / 4) * 2);
            if (a !== b) world.set(b, y + k, T.Path);
        }
        world.rect(x, y + 6, w, 1, T.Path);
    } else {
        const shopTop = seed % 2 === 1;
        world.rect(x + 2, y + (shopTop ? 1 : h - 5), 6, 4, T.Shop);
        world.rect(x + 11, y + (shopTop ? 1 : h - 5), 6, 4, T.Shop);
        for (let k = 0; k < 4; k++) {
            world.rect(x + 1 + k * 5, y + (shopTop ? 7 : 1), 3, 4, T.Flats);
            if (k !== 1 || !shopTop) world.rect(x + 1 + k * 5, y + (shopTop ? 14 : 7), 3, 4, T.Flats);
        }
        const green = shopTop ? y + 12 : y + 12;
        world.rect(x + 1, green, w - 2, 1, T.Grass);
        for (let k = 2; k < w - 2; k += 3) world.set(x + k, green, T.Forest);
    }
}

function farm(world: World, x: number, y: number): void {
    world.rect(x - 2, y - 2, 40, 20, T.Grass);
    world.rect(x, y, 4, 3, T.Farm);
    world.rect(x + 5, y, 3, 3, T.Farm);
    for (let k = 0; k < 16; k++) {
        world.set(x - 1 + k, y - 1, T.Fence);
        world.set(x - 1 + k, y + 14, T.Fence);
        world.set(x - 1, y - 1 + k, T.Fence);
        world.set(x + 14, y - 1 + k, T.Fence);
    }
    world.rect(x + 17, y - 1, 9, 7, T.Crops);
    world.rect(x + 27, y - 1, 11, 7, T.Crops);
    world.rect(x + 17, y + 7, 9, 9, T.Crops);
    world.rect(x + 27, y + 7, 11, 9, T.Crops);
}

function airport(world: World, x: number, y: number): void {
    world.rect(x - 2, y - 2, 44, 16, T.Grass);
    world.rect(x, y, 40, 4, T.Runway);
    world.rect(x + 6, y + 6, 6, 4, T.Shop);
    world.rect(x + 13, y + 6, 5, 4, T.Shop);
    world.rect(x + 4, y + 11, 16, 1, T.Path);
    world.rect(x + 1, y + 12, 24, 2, T.Road);
    world.rect(x + 23, y + 12, 2, 26, T.Road);
}

/** Fishing huts along the shore, wherever there is a beach with open water beside it. */
function harbour(world: World): void {
    let placed = 0;
    for (let x = 8; x < 90 && placed < 5; x += 3) {
        for (let y = 4; y < world.h - 6; y++) {
            const beach = world.at(x, y) === T.Sand && world.at(x + 1, y) === T.Sand;
            if (!beach || world.at(x, y + 2) !== T.Water || world.at(x, y + 8) !== T.Water) continue;
            world.rect(x, y, 2, 2, T.Fishing);
            placed++;
            x += 9;
            break;
        }
    }
}
