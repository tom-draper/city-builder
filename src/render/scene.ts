import { BOATS, type Boat } from "../sim/boats";
import type { Plane } from "../sim/planes";
import type { Simulation } from "../sim/simulation";
import type { Vehicle } from "../sim/traffic";
import type { Bird } from "../sim/wildlife";
import { colourOf, formatColour } from "../world/cell";
import type { Layout } from "../world/layout";
import { M } from "../world/materials";
import { fractalNoise, hash } from "../world/random";
import type { World } from "../world/world";
import type { Camera } from "./camera";
import type { Painter } from "./painter";
import * as S from "./sprites";

/** What is about to be drawn. `ink` is the colour, or an image when placing a stamp. */
export type Preview = { x: number; y: number; w: number; h: number; ink: string | HTMLCanvasElement | null };

const DESK = "#b9cbd6";
/** The grid appears once drawn pixels are at least this many device pixels wide. */
const GRID_SCALE = 10;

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
    private readonly glows = new Map<number, HTMLCanvasElement>();
    private readonly lampGlow = S.glow("255,196,120");
    grid = true;
    private readonly roomGlow = S.glow("255,178,92");
    private readonly carGlow = S.glow("255,236,190");

    constructor(private world: World, private layout: Layout, private sim: Simulation, private painter: Painter) {}

    draw(ctx: CanvasRenderingContext2D, cam: Camera, preview: Preview | null): void {
        const { sim } = this;
        const { scale, left, top, w, h } = cam;
        const mapW = this.world.w;
        const mapH = this.world.h;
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
        ctx.fillRect(1, 1, mapW, mapH);
        if (x1 > x0 && y1 > y0) ctx.drawImage(this.painter.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, mapW, mapH);
        ctx.clip();
        this.drawWater(ctx, view);
        this.drawClouds(ctx, view);
        this.drawLife(ctx, view);
        this.drawSky(ctx, view);
        this.drawWeather(ctx, view);
        ctx.restore();

        const colour = ambient(sim.clock.hour, sim.weather);
        if (colour.some((c) => c < 254)) {
            this.multiplyLight(ctx, cam, colour);
            this.drawWindows(ctx, view);
        }
        if (this.grid && scale >= GRID_SCALE) this.drawGrid(ctx, view);
        if (preview) this.drawPreview(ctx, preview, scale);
    }

    private drawWater(ctx: CanvasRenderingContext2D, v: View): void {
        const { world, layout, sim } = this;
        const frame = sim.time * 0.5;
        ctx.fillStyle = "rgba(255,255,255,0.4)";
        ctx.beginPath();
        for (let y = v.y0; y < v.y1; y++) {
            for (let x = v.x0; x < v.x1; x++) {
                if (layout.depth[y * world.w + x] < 2) continue;
                const offset = hash(x, y, 70);
                const beat = Math.floor(frame + offset * 5);
                if (hash(x + beat * 31, y, 71) > 0.012) continue;
                const p = (frame + offset * 5) % 1;
                const wide = p > 0.2 && p < 0.8 && x + 1 < world.w && layout.depth[y * world.w + x + 1] >= 1;
                ctx.rect(x, y, wide ? 2 : 1, 1);
            }
        }
        ctx.fill();
    }

    /** Cloud shadows on the ground. Paper with nothing drawn on it stays clean. */
    private drawClouds(ctx: CanvasRenderingContext2D, v: View): void {
        const { sim } = this;
        const alpha = 0.1 * (1 - sim.clock.darkness) * (1 - sim.weather);
        if (alpha <= 0.005) return;
        const size = this.clouds.width;
        const wrap = (n: number) => Math.round((((n % size) + size) % size) * v.scale) / v.scale - size;
        ctx.globalAlpha = alpha;
        for (let y = wrap(sim.drift.y); y < v.y1; y += size) {
            for (let x = wrap(sim.drift.x); x < v.x1; x += size) ctx.drawImage(this.clouds, x, y, size, size);
        }
        ctx.globalAlpha = 1;
        ctx.drawImage(this.painter.paper, 0, 0);
    }

    private drawLife(ctx: CanvasRenderingContext2D, v: View): void {
        const { sim } = this;
        const snap = (n: number) => Math.round(n * v.scale) / v.scale;
        const dot = (x: number, y: number) => ctx.fillRect(snap(x - 0.5), snap(y - 0.5), 1, 1);

        for (const b of sim.boats) this.drawBoat(ctx, v, b, snap);

        for (const a of [...sim.animals, ...sim.wilds.animals]) {
            if (a.indoors || !seen(v, a.x, a.y, 3)) continue;
            const kind = S.ANIMALS[a.kind][a.young > 0 ? 1 : 0];
            const img = a.left ? kind.left : kind.right;
            const x = snap(a.x - img.width / 2);
            const y = snap(a.y + ("lying" in a && a.lying ? 0.8 : 0.5) - img.height);
            // Under the trees there is only a glimpse of them.
            ctx.globalAlpha = sim.world.at(Math.floor(a.x), Math.floor(a.y)) === M.Tree ? 0.4 : 1;
            ctx.fillStyle = "rgba(20,40,30,0.25)";
            ctx.fillRect(x, y + img.height, img.width, 0.4);
            ctx.drawImage(img, x, y);
            ctx.globalAlpha = 1;
        }

        for (const c of sim.pets.cats) {
            if (c.indoors || !seen(v, c.x, c.y, 2)) continue;
            const x = snap(c.x - 0.5);
            const y = snap(c.y);
            ctx.fillStyle = "rgba(20,40,30,0.25)";
            ctx.fillRect(x, y + 0.5, 1, 0.3);
            ctx.fillStyle = S.CATS[c.coat];
            ctx.fillRect(x, y, 1, 0.5);
            // Head up, and the tail too.
            ctx.fillRect(c.left ? x - 0.2 : x + 0.7, y - 0.3, 0.5, 0.5);
            ctx.fillRect(c.left ? x + 0.9 : x - 0.1, y - 0.5, 0.2, 0.6);
        }

        // Tractors only come out for a farmer.
        for (const t of sim.people.farmed ? sim.traffic.tractors : []) {
            if (!seen(v, t.x, t.y, 5)) continue;
            const img = t.dx > 0 ? S.TRACTOR.right : S.TRACTOR.left;
            ctx.drawImage(img, snap(t.x - img.width / 2), snap(t.y - img.height / 2));
        }

        for (const p of sim.walkers) {
            const m = p.mover;
            if (!seen(v, m.x, m.y, 2)) continue;
            const { who } = p;
            // Everyone keeps a little to one side, so couples and crowds do not stack.
            const x = snap(m.x + (who.seed - 0.5) * 0.5 - 0.4);
            const step = !m.done && (sim.time * p.speed) % 1 < 0.5 ? 0.12 : 0;
            const tall = who.child ? 1.1 : 1.5;
            const y = snap(m.y + 0.6 - tall - step);
            ctx.fillStyle = "rgba(20,30,40,0.28)";
            ctx.fillRect(x + 0.2, snap(m.y + 0.5), 0.8, 0.3);
            ctx.fillStyle = S.SKINS[who.skin];
            ctx.fillRect(x, y, 0.8, 0.6);
            ctx.fillStyle = S.SHIRTS[who.shirt];
            ctx.fillRect(x, y + 0.6, 0.8, tall - 0.6);
            if (sim.pets.walked(who)) {
                const dog = m.trail(1.3);
                ctx.fillStyle = S.DOGS[Math.floor(who.seed * S.DOGS.length)];
                ctx.fillRect(snap(dog.x - 0.1), snap(dog.y + 0.1), 0.8, 0.5);
            }
            if (sim.weather > 0.35 && who.seed > 0.25) {
                ctx.fillStyle = S.SHIRTS[(who.shirt + 3) % 8];
                ctx.fillRect(x - 0.5, y - 0.6, 1.8, 0.5);
                ctx.fillRect(x - 0.1, y - 0.9, 1, 0.4);
            }
        }

        for (const c of sim.cars) {
            const m = c.mover;
            if (!seen(v, m.x, m.y, 7)) continue;
            const cells = S.vehicle(c.kind, c.colour);
            const at = cells.map((_, k) => this.along(c, k));
            ctx.fillStyle = "rgba(10,16,24,0.3)";
            for (const p of at) dot(p.x + 0.3, p.y + 0.4);
            // Back to front, so the bonnet always sits on top in a bend.
            for (let k = cells.length - 1; k >= 0; k--) {
                ctx.fillStyle = cells[k];
                dot(at[k].x, at[k].y);
            }
        }
    }

    /** Where a point `behind` the front bumper is, allowing for cars pulled in at the kerb. */
    private along(c: Vehicle, behind: number): { x: number; y: number } {
        const at = c.mover.trail(behind);
        return { x: at.x + c.mover.dy * c.side * 0.9, y: at.y - c.mover.dx * c.side * 0.9 };
    }

    private drawSky(ctx: CanvasRenderingContext2D, v: View): void {
        const { sim } = this;
        const snap = (n: number) => Math.round(n * v.scale) / v.scale;
        for (const p of sim.puffs) {
            if (!seen(v, p.x, p.y, 3)) continue;
            const t = p.age / p.life;
            const size = p.dust ? p.size * (1 - t * 0.5) : p.size * 0.7 + t * 0.9;
            ctx.globalAlpha = (1 - t) * (p.dust ? 0.8 : 0.5);
            ctx.fillStyle = p.dust ? "#e9dcc0" : "#f4f4f2";
            ctx.fillRect(snap(p.x - size / 2), snap(p.y - size / 2), snap(size), snap(size));
        }

        for (const p of sim.planes) {
            if (!seen(v, p.x, p.y, 28)) continue;
            const turn = S.heading(p.angle);
            const img = S.PLANES[p.kind][p.livery][turn];
            const x = p.x - img.width / 2;
            const y = p.y - img.height / 2;
            ctx.globalAlpha = p.altitude < 1 ? 0.3 : 0.2;
            ctx.drawImage(S.PLANE_SHADOWS[p.kind][turn], snap(x + 0.5 + p.altitude * 0.4), snap(y + 0.7 + p.altitude * 0.7));
            ctx.globalAlpha = 1;
            ctx.drawImage(img, snap(x), snap(y));
            this.drawPropellers(ctx, p, snap);
        }

        const birds = sim.birds.filter((b) => seen(v, b.x, b.y, 16));
        ctx.globalAlpha = 0.18;
        for (const b of birds) if (b.height > 0.5) ctx.drawImage(S.BIRD_SHADOW, snap(b.x + b.height * 0.4), snap(b.y + b.height * 0.8));
        ctx.globalAlpha = 1;
        for (const b of birds) {
            if (b.height > 0.5) {
                const [up, level] = S.BIRDS[b.kind];
                // Gulls mostly glide, and small birds never stop flapping.
                const beat = b.kind === "songbird" ? 16 : b.kind === "gull" ? 6 : 9;
                const glide = b.kind === "gull" && Math.sin(sim.time * 0.8 + b.phase) < 0.5;
                const img = !glide && Math.sin(sim.time * beat + b.phase) > 0.1 ? up : level;
                ctx.drawImage(img, snap(b.x - img.width / 2), snap(b.y - img.height / 2));
                continue;
            }
            this.drawSitting(ctx, b, snap);
        }
    }

    private drawSitting(ctx: CanvasRenderingContext2D, b: Bird, snap: (n: number) => number): void {
        const left = b.vx < 0;
        if (b.kind === "duck") {
            ctx.fillStyle = b.small ? "#f2d24b" : "#8a6f55";
            ctx.fillRect(snap(b.x - 0.5), snap(b.y - 0.3), b.small ? 0.7 : 1.4, 0.7);
            if (b.small) return;
            ctx.fillStyle = b.phase > 3 ? "#2f7d4f" : "#6d5642";
            ctx.fillRect(snap(b.x + (left ? -0.9 : 0.7)), snap(b.y - 0.7), 0.7, 0.7);
            return;
        }
        ctx.fillStyle = b.kind === "gull" ? "#ffffff" : "#2f2a33";
        ctx.fillRect(snap(b.x - 0.4), snap(b.y - 0.4), 0.8, 0.6);
    }

    private drawBoat(ctx: CanvasRenderingContext2D, v: View, b: Boat, snap: (n: number) => number): void {
        const { sim } = this;
        const { half, speed } = BOATS[b.kind];
        if (!seen(v, b.x, b.y, half * 2 + 8)) return;
        const [cos, sin] = [Math.cos(b.angle), Math.sin(b.angle)];
        const at = (ahead: number, side: number, size = 1) =>
            ctx.fillRect(snap(b.x + cos * ahead - sin * side - size / 2), snap(b.y + sin * ahead + cos * side - size / 2), size, size);

        // The wash spreads out behind, longer the faster it goes.
        const pace = b.speed / speed;
        if (b.kind !== "rowing" && pace > 0.15) {
            const length = Math.round((half + b.speed) * pace * 1.4);
            for (let k = 0; k < length; k++) {
                ctx.fillStyle = `rgba(255,255,255,${0.55 * pace * (1 - k / length)})`;
                const spread = Math.min(half, 2.5) * 0.4 + k * 0.28;
                for (const side of [-1, 1]) at(-half - k * 0.9, side * spread);
                if (k < length / 2) at(-half - k * 0.9, 0);
            }
        }

        const turn = S.heading(b.angle);
        const img = S.BOATS[b.kind][b.livery][turn];
        const x = b.x - img.width / 2;
        const y = b.y - img.height / 2 + (half < 6 ? Math.sin(sim.time * 1.6 + b.livery * 2 + b.x * 0.1) * 0.12 : 0);
        ctx.globalAlpha = 0.25;
        ctx.drawImage(S.BOAT_SHADOWS[b.kind][turn], snap(x + 0.4), snap(y + 0.6));
        ctx.globalAlpha = 1;
        ctx.drawImage(img, snap(x), snap(y));

        if (b.crew) {
            ctx.fillStyle = S.SHIRTS[b.crew.shirt];
            at(b.kind === "rowing" ? 0 : -1.4, 0, 0.8);
            if (b.kind === "rowing") {
                const stroke = Math.sin(sim.time * 3.2) * Math.min(1, b.speed);
                ctx.fillStyle = "#e8d6b3";
                for (const side of [-1, 1]) for (const out of [1.6, 2.2, 2.8]) at(-stroke * (out - 1) * 0.7, side * out, 0.5);
            }
        }
        // The sail swings out to the side the wind is not on.
        if (b.kind === "sail" && b.stage !== "moored") {
            const { wind } = sim;
            const across = cos * wind.y - sin * wind.x;
            const boom = 0.35 + 0.6 * Math.max(0, cos * wind.x + sin * wind.y);
            const side = across >= 0 ? 1 : -1;
            const sail = (far: number, lift: number) => at(1.2 - Math.cos(boom) * far - lift, side * (Math.sin(boom) * far + Math.sin((far / 4.5) * Math.PI) * 0.7));
            ctx.fillStyle = "rgba(11,42,69,0.25)";
            for (let far = 0; far <= 4.5; far += 0.5) sail(far, 0.6);
            ctx.fillStyle = S.sailColour(b.livery);
            for (let far = 0; far <= 4.5; far += 0.5) sail(far, 0);
        }
    }

    /** A flicker in front of each engine while it is running. */
    private drawPropellers(ctx: CanvasRenderingContext2D, p: Plane, snap: (n: number) => number): void {
        const engines = { prop: [[3.6, 0]], biplane: [[3.6, 0]], turboprop: [[2.8, -2], [2.8, 2]], jet: [], airliner: [] }[p.kind];
        if (p.stage === "parked" && p.wait <= 0) return;
        ctx.fillStyle = `rgba(255,255,255,${(this.sim.time * 13) % 1 < 0.5 ? 0.7 : 0.35})`;
        const [cos, sin] = [Math.cos(p.angle), Math.sin(p.angle)];
        for (const [ahead, side] of engines) {
            for (const blade of [-1, -0.5, 0, 0.5, 1]) {
                const across = side + blade;
                ctx.fillRect(snap(p.x + cos * ahead - sin * across - 0.25), snap(p.y + sin * ahead + cos * across - 0.25), 0.5, 0.5);
            }
        }
    }

    private drawWeather(ctx: CanvasRenderingContext2D, v: View): void {
        const { sim } = this;
        if (sim.weather <= 0.02) return;
        const snow = sim.clock.season === 3;
        const w = v.x1 - v.x0;
        const h = v.y1 - v.y0;
        const n = Math.min(900, Math.round((w * h) / 80)) * sim.weather;
        ctx.fillStyle = snow ? "rgba(255,255,255,0.95)" : "rgba(214,234,255,0.6)";
        ctx.beginPath();
        // Drops are anchored to the map, so panning moves through the weather instead of dragging it along.
        const wrap = (value: number, start: number, size: number) => start + ((((value - start) % size) + size) % size);
        for (let k = 0; k < n; k++) {
            const a = hash(k, 1, 80);
            const b = hash(k, 2, 80);
            const speed = (snow ? 5 : 70) * (0.8 + hash(k, 3, 80) * 0.5);
            const y = wrap(b * 9973 + sim.time * speed, v.y0, h);
            const sway = snow ? Math.sin(sim.time + k) : -sim.time * speed * 0.2;
            const x = wrap(a * 9973 + sway, v.x0, w);
            if (snow) ctx.rect(x, y, 0.5, 0.5);
            else ctx.rect(x, y, 0.2, 1.6);
        }
        ctx.fill();
    }

    private multiplyLight(ctx: CanvasRenderingContext2D, cam: Camera, colour: [number, number, number]): void {
        const { light, lightCtx: l, sim, layout } = this;
        // One light pixel for each drawn pixel, smoothed when it is laid over the scene.
        const unit = cam.scale;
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
            const spot = (img: HTMLCanvasElement, x: number, y: number, r: number, alpha: number) => {
                const px = x + ox;
                const py = y + oy;
                if (px < -r || py < -r || px > w + r || py > h + r) return;
                l.globalAlpha = alpha;
                l.drawImage(img, px - r, py - r, r * 2, r * 2);
            };
            for (const p of layout.lamps) spot(this.glowOf(p.cells[0]), p.x, p.y, 6 + Math.sqrt(p.cells.length) * 3, night * 0.75);
            for (const g of layout.windows) if (this.roomLit(g.cells[0])) spot(this.roomGlow, g.x, g.y + 1, 4 + g.cells.length * 0.4, night * 0.3);
            for (const c of sim.cars) if (!c.parked || c.dwell > 0) spot(this.carGlow, c.mover.x + c.mover.dx * 3.5, c.mover.y + c.mover.dy * 3.5, 5, night * 0.8);
            for (const b of sim.boats) {
                if (b.stage === "moored" && b.kind !== "ferry") continue;
                // Ships are lit from end to end.
                const { half } = BOATS[b.kind];
                const lamps = half > 4 ? [-0.6, 0, 0.6] : [0];
                for (const f of lamps) spot(this.lampGlow, b.x + Math.cos(b.angle) * half * f, b.y + Math.sin(b.angle) * half * f, 4 + half, night * 0.6);
            }
            for (const p of sim.planes) {
                // Landing lights reach out ahead once it is near the ground.
                const ahead = p.stage === "parked" ? 0 : 7;
                spot(this.carGlow, p.x + Math.cos(p.angle) * ahead, p.y + Math.sin(p.angle) * ahead, 9, night * 0.8 * (1 - p.altitude / 25));
            }
        }

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "multiply";
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(light, 0, 0, w * unit, h * unit);
        ctx.restore();
    }

    /** A glow in the colour a lamp was drawn. */
    private glowOf(i: number): HTMLCanvasElement {
        const colour = colourOf(this.world.cells[i]);
        let glow = this.glows.get(colour);
        if (!glow) this.glows.set(colour, (glow = S.glow(`${colour >> 16},${(colour >> 8) & 255},${colour & 255}`)));
        return glow;
    }

    /** Lights are on where somebody is in, and shops keep a few on for show. Empty buildings stay dark. */
    private roomLit(i: number): boolean {
        const { people } = this.sim;
        const seed = hash(i, 0, 72);
        const k = this.layout.buildingAt[i];
        const { people: room } = this.layout.buildings[k];
        if (!people.uses(k)) return false;
        if (room > 2 && hash(i, 1, 73) > (1.4 * people.inside[k]) / room) return false;
        return seed >= 0.2 && lit(seed, this.sim.clock.hour, seed > 0.92);
    }

    /** Things that shine, drawn after the darkness so they keep their full colour. */
    private drawWindows(ctx: CanvasRenderingContext2D, v: View): void {
        const { layout, sim, world } = this;
        const { hour, darkness } = sim.clock;
        if (darkness < 0.05 && hour < 17) return;
        const shine = (cells: number[]) => {
            for (const i of cells) ctx.rect(i % world.w, (i / world.w) | 0, 1, 1);
        };

        for (const [shade, colour] of ["#ffd98a", "#ffc766", "#fff0c2"].entries()) {
            ctx.fillStyle = colour;
            ctx.beginPath();
            for (const g of layout.windows) {
                if (g.cells[0] % 3 === shade && seen(v, g.x, g.y, 12) && this.roomLit(g.cells[0])) shine(g.cells);
            }
            ctx.fill();
        }
        if (darkness < 0.15) return;

        for (const l of layout.lamps) {
            if (!seen(v, l.x, l.y, 12)) continue;
            ctx.fillStyle = formatColour(colourOf(world.cells[l.cells[0]]));
            ctx.beginPath();
            shine(l.cells);
            ctx.fill();
        }

        const lights = (colour: string, forward: boolean) => {
            ctx.fillStyle = colour;
            ctx.beginPath();
            for (const c of sim.cars) {
                const { dx, dy } = c.mover;
                if (c.parked && c.dwell <= 0) continue;
                const at = this.along(c, forward ? 0 : c.length - 1);
                const d = forward ? 0.35 : -0.35;
                for (const side of [-0.35, 0.35]) ctx.rect(at.x + dx * d + dy * side - 0.15, at.y + dy * d + dx * side - 0.15, 0.3, 0.3);
            }
            if (forward) for (const b of sim.boats) if (b.stage !== "moored") ctx.rect(b.x - 0.5, b.y - 0.5, 1, 1);
            else if (sim.time % 1.2 < 0.6) for (const p of sim.planes) if (p.stage !== "parked") ctx.rect(p.x - 0.5, p.y - 0.5, 1, 1);
            ctx.fill();
        };
        lights("#fff3cf", true);
        lights("#ff5a4a", false);
    }

    private drawGrid(ctx: CanvasRenderingContext2D, v: View): void {
        const line = 1 / v.scale;
        for (const [every, colour] of [[1, "rgba(20,30,70,0.09)"], [8, "rgba(20,30,70,0.16)"]] as const) {
            ctx.fillStyle = colour;
            for (let x = Math.ceil(v.x0 / every) * every; x < v.x1; x += every) ctx.fillRect(x, v.y0, line, v.y1 - v.y0);
            for (let y = Math.ceil(v.y0 / every) * every; y < v.y1; y += every) ctx.fillRect(v.x0, y, v.x1 - v.x0, line);
        }
    }

    private drawPreview(ctx: CanvasRenderingContext2D, p: Preview, scale: number): void {
        const line = Math.max(1, Math.round(scale / 8)) / scale;
        const { x, y, w, h, ink } = p;
        if (ink instanceof HTMLCanvasElement) {
            ctx.drawImage(ink, x, y);
        } else {
            ctx.fillStyle = ink ?? "#fffdf5";
            ctx.globalAlpha = 0.75;
            ctx.fillRect(x, y, w, h);
            ctx.globalAlpha = 1;
        }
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
