import { formatColour } from "../world/cell";
import { M } from "../world/materials";
import { hash, noise } from "../world/random";
import type { Box, World } from "../world/world";
import { hex, mix, rgb } from "./colour";

/** Shades each change of season passes through. */
const STEPS = 64;
const PAPER = hex("#fffdf5");
const PAPER_DOT = hex("#e6e0cf");
const LEAVES = ["#d98a2b", "#c94f2c", "#e0b040", "#b5702e"].map(hex);
const STRAW = hex("#b9a04a");
const EARTH = hex("#8f6c40");
const SNOW = hex("#f3f8fc");

const ramp = (at: number, from: number, to: number) => Math.min(1, Math.max(0, (at - from) / (to - from)));

/** How far autumn and winter have taken hold. Both are zero in spring and summer. */
function hold(year: number): { autumn: number; snow: number } {
    return {
        autumn: ramp(year, 1.85, 2.3) * (1 - ramp(year, 2.85, 3.2)),
        snow: ramp(year, 2.85, 3.2) * (1 - ramp(year, 3.7, 4)),
    };
}

/** The colour of a plant at a time of year. Spring and summer show exactly what was drawn. */
export function inSeason(material: number, colour: number, x: number, y: number, year: number): number {
    const drawn = rgb((colour >> 16) & 255, (colour >> 8) & 255, colour & 255);
    if (material !== M.Grass && material !== M.Tree && material !== M.Flower && material !== M.Hedge) return drawn;
    const { autumn, snow } = hold(year);
    if (autumn === 0 && snow === 0) return drawn;
    if (material === M.Tree) {
        // Trunks and other browns are left alone, only leaves turn.
        const leaf = ((colour >> 8) & 255) > ((colour >> 16) & 255) * 0.9;
        if (!leaf) return drawn;
        const light = Math.max(0.6, Math.min(1.25, ((colour >> 8) & 255) / 140));
        const kind = Math.floor(noise(x / 6, y / 6, 31) * 7.99) % LEAVES.length;
        const turned = LEAVES[kind];
        const lit = rgb(Math.min(255, (turned & 255) * light), Math.min(255, ((turned >> 8) & 255) * light), Math.min(255, ((turned >> 16) & 255) * light));
        return mix(mix(drawn, lit, autumn * 0.75), SNOW, snow * (0.3 + hash(x, y, 32) * 0.3));
    }
    if (material === M.Grass) return mix(mix(drawn, STRAW, autumn * 0.42), SNOW, snow * (0.62 + noise(x / 9, y / 9, 33) * 0.3));
    if (material === M.Hedge) return mix(drawn, SNOW, snow * 0.4);
    return mix(mix(drawn, EARTH, autumn * 0.55), SNOW, snow * 0.78);
}

/** An offscreen canvas with direct access to its pixels. */
class Sheet {
    readonly canvas = document.createElement("canvas");
    readonly px: Uint32Array;
    private readonly ctx: CanvasRenderingContext2D;
    private readonly image: ImageData;

    constructor(w: number, h: number) {
        this.canvas.width = w;
        this.canvas.height = h;
        this.ctx = this.canvas.getContext("2d")!;
        this.image = this.ctx.createImageData(w, h);
        this.px = new Uint32Array(this.image.data.buffer);
    }

    show(b: Box): void {
        this.ctx.putImageData(this.image, 0, 0, b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
    }
}

/** Keeps an offscreen copy of the drawing, one image pixel per drawn pixel, up to date. */
export class Painter {
    private readonly drawing: Sheet;
    private readonly blank: Sheet;
    private revision = -1;
    private step = -1;

    constructor(private world: World) {
        this.drawing = new Sheet(world.w, world.h);
        this.blank = new Sheet(world.w, world.h);
    }

    get canvas(): HTMLCanvasElement {
        return this.drawing.canvas;
    }

    /** Only the paper nothing has been drawn on, clear everywhere else. */
    get paper(): HTMLCanvasElement {
        return this.blank.canvas;
    }

    update(year: number): void {
        const { autumn, snow } = hold(year);
        const held = Math.round(autumn * STEPS) * 1000 + Math.round(snow * STEPS);
        if (this.world.revision === this.revision && held === this.step) return;
        const { w, h, cells } = this.world;
        // A new season repaints everything, an edit only the pixels around it.
        const changed = this.world.takeChanged();
        const b = held !== this.step || this.revision < 0 ? { x0: 0, y0: 0, x1: w - 1, y1: h - 1 } : changed;
        this.revision = this.world.revision;
        this.step = held;
        if (!b) return;
        for (let y = b.y0; y <= b.y1; y++) {
            for (let x = b.x0, i = y * w + x; x <= b.x1; x++, i++) {
                const c = cells[i];
                const paper = x % 8 === 4 && y % 8 === 4 ? PAPER_DOT : PAPER;
                this.drawing.px[i] = c === 0 ? paper : inSeason(c >>> 24, c & 0xffffff, x, y, year);
                this.blank.px[i] = c === 0 ? paper : 0;
            }
        }
        this.drawing.show(b);
        this.blank.show(b);
    }
}

/** A small sample for the paintbox, with the given colours scattered over it. */
export function paintSwatch(canvas: HTMLCanvasElement, colours: number[]): void {
    const ctx = canvas.getContext("2d")!;
    const n = canvas.width;
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            ctx.fillStyle = formatColour(colours[Math.floor(hash(x, y, 41) * colours.length)]);
            ctx.fillRect(x, y, 1, 1);
        }
    }
}
