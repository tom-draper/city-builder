import type { Simulation } from "../sim/simulation";
import type { Building, Layout } from "../world/layout";
import { fractalNoise, hash } from "../world/random";
import { T } from "../world/tiles";
import type { World } from "../world/world";
import { facade } from "./buildings";
import type { Camera } from "./camera";
import type { Painter } from "./painter";
import * as S from "./sprites";

export type Preview = { x: number; y: number; w: number; h: number; erase: boolean };

const DESK = "#b9cbd6";
/** Art pixels per light map pixel. */
const LIGHT = 2;

/** Colour the sky multiplies over the scene, by hour. */
const AMBIENT: [number, [number, number, number]][] = [
    [0, [50, 62, 124]],
    [4.8, [56, 68, 130]],
    [6, [182, 150, 178]],
    [7, [255, 224, 200]],
    [8.5, [255, 255, 255]],
    [16.5, [255, 255, 255]],
    [18.3, [255, 214, 166]],
    [19.4, [226, 174, 178]],
    [20.6, [104, 102, 164]],
    [22, [50, 62, 124]],
    [24, [50, 62, 124]],
];

function ambient(hour: number, weather: number): [number, number, number] {
    let i = 0;
    while (AMBIENT[i + 1][0] < hour) i++;
    const [h0, a] = AMBIENT[i];
    const [h1, b] = AMBIENT[i + 1];
    const t = (hour - h0) / (h1 - h0);
    const grey = [0.76, 0.81, 0.88];
    return [0, 1, 2].map((k) => (a[k] + (b[k] - a[k]) * t) * (1 - weather * (1 - grey[k]))) as [number, number, number];
}

/** Whether something on a timer is lit: on at dusk, off late at night or at dawn. */
function lit(seed: number, hour: number, allNight: boolean): boolean {
    const on = 17.4 + seed * 2.4;
    const off = allNight ? 29.5 + seed : 22 + seed * 3.5;
    const h = hour < 12 ? hour + 24 : hour;
    return h >= on && h < off;
}

export class Scene {
    private readonly light = document.createElement("canvas");
    private readonly lightCtx = this.light.getContext("2d")!;
    private readonly clouds = makeClouds();
    private readonly lampGlow = S.glow("255,196,120");
    private readonly roomGlow = S.glow("255,178,92");
    private readonly carGlow = S.glow("255,236,190");

    constructor(private world: World, private layout: Layout, private sim: Simulation, private painter: Painter) {}

    draw(ctx: CanvasRenderingContext2D, cam: Camera, preview: Preview | null): void {
        const { sim } = this;
        const { scale, left, top, w, h } = cam;
        const mapW = this.world.w * 8;
        const mapH = this.world.h * 8;
        const x0 = Math.max(0, Math.floor(-left / scale));
        const y0 = Math.max(0, Math.floor(-top / scale));
        const x1 = Math.min(mapW, Math.ceil((w - left) / scale));
        const y1 = Math.min(mapH, Math.ceil((h - top) / scale));
        const view: View = { x0, y0, x1, y1, scale };

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = DESK;
        ctx.fillRect(0, 0, w, h);
        ctx.setTransform(scale, 0, 0, scale, left, top);
        ctx.fillStyle = "rgba(30,50,80,0.25)";
        ctx.fillRect(3, 3, mapW, mapH);
        if (x1 > x0 && y1 > y0) ctx.drawImage(this.painter.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, mapW, mapH);
        ctx.clip();
        this.drawWater(ctx, view);
        this.drawLamps(ctx, view);
        this.drawLife(ctx, view);
        this.drawSky(ctx, view);
        this.drawWeather(ctx, view);
        ctx.restore();

        const colour = ambient(sim.clock.hour, sim.weather);
        if (colour.some((c) => c < 254)) {
            this.multiplyLight(ctx, cam, colour);
            this.drawWindows(ctx, view);
        }
        if (preview) this.drawPreview(ctx, preview, scale);
    }

    private drawWater(ctx: CanvasRenderingContext2D, v: View): void {
        const { world, layout, sim } = this;
        const frame = sim.time * 0.7;
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.beginPath();
        for (let ty = v.y0 >> 3; ty < Math.ceil(v.y1 / 8); ty++) {
            for (let tx = v.x0 >> 3; tx < Math.ceil(v.x1 / 8); tx++) {
                const i = ty * world.w + tx;
                if (layout.depth[i] < 2) continue;
                const offset = hash(tx, ty, 70);
                const beat = Math.floor(frame + offset * 5);
                const r = hash(tx + beat * 31, ty, 71);
                if (r > 0.055) continue;
                const p = (frame + offset * 5) % 1;
                const len = p < 0.2 || p > 0.8 ? 1 : 3;
                ctx.rect(tx * 8 + Math.floor(offset * 5) + (len === 1 ? 1 : 0), ty * 8 + Math.floor(r * 140), len, 1);
            }
        }
        ctx.fill();
    }

    private drawLamps(ctx: CanvasRenderingContext2D, v: View): void {
        ctx.fillStyle = "#39424c";
        ctx.beginPath();
        for (const l of this.layout.lamps) if (seen(v, l.x, l.y, 2)) ctx.rect(l.x, l.y - 1, 1, 2);
        ctx.fill();
    }

    private drawLife(ctx: CanvasRenderingContext2D, v: View): void {
        const { sim } = this;
        const snap = (n: number) => Math.round(n * v.scale) / v.scale;

        for (const b of sim.boats) {
            const m = b.mover;
            if (!seen(v, m.x, m.y, 16)) continue;
            const x = snap(m.x);
            const y = snap(m.y + Math.sin(sim.time * 1.6 + b.home) * 0.4);
            if (!m.done) {
                ctx.fillStyle = "rgba(255,255,255,0.45)";
                for (let k = 1; k < 5; k++) {
                    const spread = 1 + k * 0.7;
                    const back = 4 + k * 2;
                    const jig = (sim.time * 6 + k) % 2 < 1 ? 0 : 0.5;
                    for (const side of [-1, 1]) {
                        ctx.fillRect(snap(x - m.dx * back - m.dy * side * spread - 0.5 + jig), snap(y - m.dy * back + m.dx * side * spread - 0.5), 1, 1);
                    }
                }
            }
            const img = S.BOAT[S.facing(m.dx, m.dy)];
            ctx.globalAlpha = 0.22;
            ctx.fillStyle = "#0b3b66";
            ctx.fillRect(snap(x - img.width / 2) + 1, snap(y - img.height / 2) + 2, img.width, img.height - 1);
            ctx.globalAlpha = 1;
            ctx.drawImage(img, snap(x - img.width / 2), snap(y - img.height / 2));
        }

        for (const a of sim.animals) {
            if (!seen(v, a.x, a.y, 6)) continue;
            const kind = a.sheep ? S.SHEEP : S.COW;
            const img = a.left ? kind.left : kind.right;
            const x = snap(a.x - 2.5);
            const y = snap(a.y - 3);
            ctx.fillStyle = "rgba(20,40,30,0.25)";
            ctx.fillRect(x + 1, y + 3, img.width, 1.5);
            ctx.drawImage(img, x, y);
        }

        for (const p of sim.walkers) {
            const m = p.mover;
            if (!seen(v, m.x, m.y, 4)) continue;
            // Everyone keeps a little to one side, so couples and crowds do not stack.
            const x = snap(m.x + ((p.home % 5) - 2) * 0.8 - 1);
            const y = snap(m.y + ((p.home % 3) - 1) - 2);
            const stride = !m.done && (sim.time * p.speed * 0.45) % 1 < 0.5;
            ctx.fillStyle = "rgba(20,30,40,0.28)";
            ctx.fillRect(x + 1, y + 3, 2, 1);
            ctx.fillStyle = S.SKINS[p.skin];
            ctx.fillRect(x, y, 2, 1);
            ctx.fillStyle = S.SHIRTS[p.shirt];
            ctx.fillRect(x, y + 1, 2, 1.5);
            ctx.fillStyle = "#33415c";
            ctx.fillRect(stride ? x : x + 1, y + 2.5, 1, 1);
        }

        for (const c of sim.cars) {
            const m = c.mover;
            if (!seen(v, m.x, m.y, 6)) continue;
            const img = (c.van ? S.VANS : S.CARS)[c.colour][S.facing(m.dx, m.dy)];
            const x = snap(m.x - img.width / 2);
            const y = snap(m.y - img.height / 2);
            ctx.fillStyle = "rgba(10,16,24,0.3)";
            ctx.fillRect(x + 1, y + 1, img.width, img.height);
            ctx.drawImage(img, x, y);
        }
    }

    private drawSky(ctx: CanvasRenderingContext2D, v: View): void {
        const { sim } = this;
        const snap = (n: number) => Math.round(n * v.scale) / v.scale;
        for (const p of sim.puffs) {
            if (!seen(v, p.x, p.y, 6)) continue;
            const t = p.age / p.life;
            const size = p.dust ? p.size * (1 - t * 0.5) : p.size + t * 2.5;
            ctx.globalAlpha = (1 - t) * (p.dust ? 0.8 : 0.5);
            ctx.fillStyle = p.dust ? "#e9dcc0" : "#f4f4f2";
            ctx.fillRect(snap(p.x - size / 2), snap(p.y - size / 2), snap(size), snap(size));
        }

        for (const p of sim.planes) {
            const facing = p.strip.horizontal ? S.facing(p.dir, 0) : S.facing(0, p.dir);
            const img = S.PLANES[p.colour][facing];
            const x = p.x - img.width / 2;
            const y = p.y - img.height / 2;
            ctx.globalAlpha = p.grounded ? 0.3 : 0.2;
            ctx.drawImage(S.PLANE_SHADOW[facing], snap(x + 1 + p.altitude * 0.4), snap(y + 2 + p.altitude * 0.7));
            ctx.globalAlpha = 1;
            ctx.drawImage(img, snap(x), snap(y));
        }

        ctx.globalAlpha = 0.16;
        for (const b of sim.birds) ctx.drawImage(S.BIRD_SHADOW, snap(b.x + 6), snap(b.y + 14));
        ctx.globalAlpha = 1;
        for (const b of sim.birds) {
            const flap = Math.sin(sim.time * 9 + b.phase) > 0.2 && Math.sin(sim.time * 0.9 + b.phase) > -0.3;
            ctx.drawImage(S.BIRD[flap ? 0 : 1], snap(b.x), snap(b.y));
        }

        const size = this.clouds.width * 3;
        const drift = Math.round(((sim.time * 5) % size) * v.scale) / v.scale;
        ctx.globalAlpha = 0.1 * (1 - sim.clock.darkness) * (1 - sim.weather);
        if (ctx.globalAlpha > 0.005) {
            for (let y = 0; y < v.y1; y += size) {
                for (let x = drift - size; x < v.x1; x += size) ctx.drawImage(this.clouds, x, y, size, size);
            }
        }
        ctx.globalAlpha = 1;
    }

    private drawWeather(ctx: CanvasRenderingContext2D, v: View): void {
        const { sim } = this;
        if (sim.weather <= 0.02) return;
        const snow = sim.clock.season === 3;
        const w = v.x1 - v.x0;
        const h = v.y1 - v.y0;
        const n = Math.min(900, Math.round((w * h) / 520)) * sim.weather;
        ctx.fillStyle = snow ? "rgba(255,255,255,0.95)" : "rgba(214,234,255,0.6)";
        ctx.beginPath();
        // Drops are anchored to the map, so panning moves through the weather instead of dragging it along.
        const wrap = (value: number, start: number, size: number) => start + ((((value - start) % size) + size) % size);
        for (let k = 0; k < n; k++) {
            const a = hash(k, 1, 80);
            const b = hash(k, 2, 80);
            const speed = (snow ? 14 : 210) * (0.8 + hash(k, 3, 80) * 0.5);
            const y = wrap(b * 9973 + sim.time * speed, v.y0, h);
            const sway = snow ? Math.sin(sim.time + k) * 3 : -sim.time * speed * 0.2;
            const x = wrap(a * 9973 + sway, v.x0, w);
            if (snow) ctx.rect(Math.round(x), Math.round(y), 1, 1);
            else ctx.rect(Math.round(x), Math.round(y), 0.5, 4);
        }
        ctx.fill();
    }

    private multiplyLight(ctx: CanvasRenderingContext2D, cam: Camera, colour: [number, number, number]): void {
        const { light, lightCtx: l, sim, layout } = this;
        const unit = cam.scale * LIGHT;
        const w = Math.ceil(cam.w / unit) + 1;
        const h = Math.ceil(cam.h / unit) + 1;
        if (light.width !== w || light.height !== h) {
            light.width = w;
            light.height = h;
        }
        l.setTransform(1, 0, 0, 1, 0, 0);
        l.globalCompositeOperation = "source-over";
        l.globalAlpha = 1;
        l.fillStyle = `rgb(${colour.map(Math.round).join(",")})`;
        l.fillRect(0, 0, w, h);

        const night = sim.clock.darkness;
        if (night > 0.05) {
            const ox = cam.left / unit;
            const oy = cam.top / unit;
            l.globalCompositeOperation = "lighter";
            const spot = (img: HTMLCanvasElement, x: number, y: number, radius: number, alpha: number) => {
                const px = x / LIGHT + ox;
                const py = y / LIGHT + oy;
                const r = radius / LIGHT;
                if (px < -r || py < -r || px > w + r || py > h + r) return;
                l.globalAlpha = alpha;
                l.drawImage(img, px - r, py - r, r * 2, r * 2);
            };
            for (const p of layout.lamps) spot(this.lampGlow, p.x, p.y + 2, 26, night * 0.75);
            for (const b of layout.buildings) {
                if (!lit(b.seed, sim.clock.hour, b.type === T.Shop)) continue;
                spot(this.roomGlow, (b.x + b.w / 2) * 8, (b.y + b.h) * 8, 8 + b.w * 5, night * 0.42);
            }
            for (const c of sim.cars) spot(this.carGlow, c.mover.x + c.mover.dx * 10, c.mover.y + c.mover.dy * 10, 13, night * 0.8);
            for (const b of sim.boats) spot(this.lampGlow, b.mover.x, b.mover.y, 16, night * 0.6);
            for (const p of sim.planes) spot(this.carGlow, p.x, p.y, 20, night * 0.7);
            for (const s of layout.strips) {
                for (let k = 0; k <= s.length; k += 3) {
                    for (const side of [0, s.width]) {
                        spot(this.lampGlow, (s.horizontal ? s.x + k : s.x + side) * 8, (s.horizontal ? s.y + side : s.y + k) * 8, 9, night * 0.7);
                    }
                }
            }
        }

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "multiply";
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(light, 0, 0, w * unit, h * unit);
        ctx.restore();
    }

    /** Things that shine, drawn after the darkness so they keep their full colour. */
    private drawWindows(ctx: CanvasRenderingContext2D, v: View): void {
        const { layout, sim } = this;
        const { hour, darkness } = sim.clock;
        if (darkness < 0.05 && hour < 17) return;

        for (const [shade, colour] of ["#ffd98a", "#ffc766", "#fff0c2"].entries()) {
            ctx.fillStyle = colour;
            ctx.beginPath();
            for (const b of layout.buildings) {
                const x = b.x * 8;
                const y = b.y * 8;
                if (x > v.x1 || y > v.y1 || x + b.w * 8 < v.x0 || y + b.h * 8 < v.y0) continue;
                const { windows } = facade(b.type, b.w, b.h);
                for (let k = 0; k < windows.length; k++) {
                    const seed = hash(k, Math.floor(b.seed * 1e6), 72);
                    if (Math.floor(seed * 300) % 3 !== shade || !roomLit(b, seed, hour)) continue;
                    const r = windows[k];
                    ctx.rect(x + r.x, y + r.y, r.w, r.h);
                }
            }
            ctx.fill();
        }
        if (darkness < 0.15) return;

        ctx.fillStyle = "#fff3cf";
        ctx.beginPath();
        for (const l of layout.lamps) if (seen(v, l.x, l.y, 2)) ctx.rect(l.x, l.y - 1, 1, 1);
        for (const c of sim.cars) {
            const { x, y, dx, dy } = c.mover;
            for (const side of [-1.5, 0.5]) ctx.rect(x + dx * 2.5 + (dx ? -0.5 : side), y + dy * 2.5 + (dy ? -0.5 : side), 1, 1);
        }
        for (const b of sim.boats) ctx.rect(b.mover.x - 0.5, b.mover.y - 0.5, 1, 1);
        ctx.fill();

        ctx.fillStyle = "#ff5a4a";
        ctx.beginPath();
        for (const c of sim.cars) {
            const { x, y, dx, dy } = c.mover;
            for (const side of [-1.5, 0.5]) ctx.rect(x - dx * 2.5 + (dx ? -0.5 : side), y - dy * 2.5 + (dy ? -0.5 : side), 1, 1);
        }
        if (sim.time % 1.2 < 0.6) for (const p of sim.planes) ctx.rect(p.x - 0.5, p.y - 0.5, 1, 1);
        ctx.fill();
    }

    private drawPreview(ctx: CanvasRenderingContext2D, p: Preview, scale: number): void {
        const line = Math.max(1, Math.round(scale / 2)) / scale;
        const [x, y, w, h] = [p.x * 8, p.y * 8, p.w * 8, p.h * 8];
        ctx.fillStyle = p.erase ? "rgba(255,71,71,0.22)" : "rgba(255,255,255,0.25)";
        ctx.fillRect(x, y, w, h);
        for (const [grow, colour] of [[line, "rgba(20,30,70,0.55)"], [0, "#ffffff"]] as const) {
            ctx.fillStyle = colour;
            const [a, b, c, d] = [x - grow, y - grow, w + grow * 2, h + grow * 2];
            ctx.fillRect(a, b, c, line);
            ctx.fillRect(a, b + d - line, c, line);
            ctx.fillRect(a, b, line, d);
            ctx.fillRect(a + c - line, b, line, d);
        }
    }
}

type View = { x0: number; y0: number; x1: number; y1: number; scale: number };

function seen(v: View, x: number, y: number, r: number): boolean {
    return x > v.x0 - r && y > v.y0 - r && x < v.x1 + r && y < v.y1 + r;
}

function roomLit(b: Building, seed: number, hour: number): boolean {
    if (b.type === T.Shop) return lit(seed * 0.3, hour, true);
    // One room in five stays dark, and flats have a few night owls.
    if (seed < 0.2) return false;
    return lit(seed, hour, b.type === T.Flats && seed > 0.86);
}

/** Tileable cloud shadows, kept low resolution so their edges match the pixel art. */
function makeClouds(): HTMLCanvasElement {
    const n = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            // Cross-fade the noise with itself, shifted by one tile, to hide the seam.
            const u = x / n;
            const v = y / n;
            const at = (dx: number, dy: number) => fractalNoise((x + dx) / 44, (y + dy) / 30, 90);
            const value =
                (at(0, 0) * (1 - u) + at(-n, 0) * u) * (1 - v) + (at(0, -n) * (1 - u) + at(-n, -n) * u) * v;
            const i = (y * n + x) * 4;
            image.data[i + 2] = 40;
            image.data[i + 3] = value > 0.56 ? 255 : 0;
        }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
}
