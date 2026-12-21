import { type Camera } from "./render/camera";
import type { Preview } from "./render/scene";
import { brushOrigin, fillTiles, type Point, rectTiles, strokeTiles } from "./world/brush";
import { T } from "./world/tiles";
import type { World } from "./world/world";

export type Mode = "brush" | "box" | "fill";

export type Tool = { type: number; size: number; mode: Mode };

type Actions = {
    paint(tiles: Set<number>, type: number): void;
    finish(): void;
    abandon(): void;
    pickUp(type: number): void;
};

type Drag =
    | { kind: "paint"; id: number; start: Point; last: Point; button: number }
    | { kind: "box"; id: number; start: Point; last: Point }
    | { kind: "pan"; id: number }
    | { kind: "pinch"; distance: number; scale: number };

/** Turns mouse, touch and pen gestures on the map into painting, panning and zooming. */
export class MapInput {
    private readonly pointers = new Map<number, Point>();
    private drag: Drag | null = null;
    private hover: Point | null = null;
    private wheel = 0;
    spaceHeld = false;

    constructor(private el: HTMLCanvasElement, private cam: Camera, private world: World, private tool: Tool, private act: Actions) {
        el.addEventListener("pointerdown", this.down);
        el.addEventListener("pointermove", this.move);
        el.addEventListener("pointerup", this.up);
        el.addEventListener("pointercancel", this.cancelled);
        el.addEventListener("pointerleave", () => (this.hover = null));
        el.addEventListener("wheel", this.onWheel, { passive: false });
        el.addEventListener("contextmenu", (e) => e.preventDefault());
    }

    get preview(): Preview | null {
        const erase = this.tool.type === T.Empty;
        if (this.drag?.kind === "box") {
            const { start: a, last: b } = this.drag;
            return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1, erase };
        }
        if (!this.hover || this.drag?.kind === "pan" || this.drag?.kind === "pinch") return null;
        const size = this.tool.mode === "brush" ? this.tool.size : 1;
        return { ...brushOrigin(this.hover, size), w: size, h: size, erase };
    }

    private device(e: MouseEvent): Point {
        const ratio = this.el.width / this.el.clientWidth;
        return { x: e.clientX * ratio, y: e.clientY * ratio };
    }

    private tile(p: Point): Point {
        const at = this.cam.toArt(p.x, p.y);
        return { x: Math.floor(at.x / 8), y: Math.floor(at.y / 8) };
    }

    private readonly down = (e: PointerEvent) => {
        const p = this.device(e);
        this.pointers.set(e.pointerId, p);
        this.el.setPointerCapture(e.pointerId);
        if (this.pointers.size === 2) {
            // A second finger means the first one was never meant to paint.
            if (this.drag?.kind === "paint") this.act.abandon();
            this.drag = { kind: "pinch", distance: this.spread(), scale: this.cam.scale };
            return;
        }
        if (this.drag) return;
        if (e.button === 1 || e.button === 2 || this.spaceHeld) {
            e.preventDefault();
            this.drag = { kind: "pan", id: e.pointerId };
            this.el.classList.add("panning");
            return;
        }
        if (e.button !== 0) return;
        const at = this.tile(p);
        if (e.altKey) {
            if (this.world.inside(at.x, at.y)) this.act.pickUp(this.world.at(at.x, at.y));
        } else if (this.tool.mode === "fill") {
            this.act.paint(fillTiles(this.world, at), this.tool.type);
            this.act.finish();
        } else if (this.tool.mode === "box") {
            this.drag = { kind: "box", id: e.pointerId, start: at, last: at };
        } else {
            this.drag = { kind: "paint", id: e.pointerId, start: at, last: at, button: e.button };
            this.act.paint(strokeTiles(this.world, at, at, this.tool.size), this.tool.type);
        }
    };

    private readonly move = (e: PointerEvent) => {
        const p = this.device(e);
        this.hover = e.pointerType === "touch" ? null : this.tile(p);
        const before = this.pointers.get(e.pointerId);
        if (!before) return;
        const { drag } = this;
        if (drag?.kind === "pinch") {
            const a = this.centre();
            this.pointers.set(e.pointerId, p);
            if (this.pointers.size < 2) return;
            const b = this.centre();
            this.cam.panBy(b.x - a.x, b.y - a.y);
            this.cam.zoomTo((drag.scale * this.spread()) / drag.distance, b.x, b.y);
            return;
        }
        this.pointers.set(e.pointerId, p);
        if (!drag || drag.id !== e.pointerId) return;
        if (drag.kind === "pan") {
            this.cam.panBy(p.x - before.x, p.y - before.y);
            return;
        }
        const to = this.tile(p);
        if (drag.kind === "paint") {
            if (e.shiftKey) {
                if (Math.abs(to.x - drag.start.x) > Math.abs(to.y - drag.start.y)) to.y = drag.start.y;
                else to.x = drag.start.x;
            } else {
                drag.start = to;
            }
            this.act.paint(strokeTiles(this.world, drag.last, to, this.tool.size), this.tool.type);
            if (e.shiftKey) this.hover = to;
        }
        drag.last = to;
    };

    private readonly up = (e: PointerEvent) => {
        this.pointers.delete(e.pointerId);
        const { drag } = this;
        if (!drag) return;
        if (drag.kind === "pinch") {
            // Wait for both fingers to lift, so the last one does not leave a mark.
            if (this.pointers.size === 0) this.drag = null;
            return;
        }
        if (drag.id !== e.pointerId) return;
        this.drag = null;
        this.el.classList.remove("panning");
        if (drag.kind === "box") this.act.paint(rectTiles(this.world, drag.start, drag.last), this.tool.type);
        if (drag.kind !== "pan") this.act.finish();
    };

    private readonly cancelled = (e: PointerEvent) => {
        if (this.drag?.kind === "paint") this.act.abandon();
        this.pointers.delete(e.pointerId);
        if (this.drag?.kind !== "pinch" || this.pointers.size === 0) this.drag = null;
        this.el.classList.remove("panning");
    };

    private readonly onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 33 : 1;
        this.wheel += e.deltaY * unit * (e.ctrlKey ? 6 : 1);
        const steps = Math.trunc(this.wheel / 80);
        if (steps === 0) return;
        this.wheel -= steps * 80;
        const p = this.device(e);
        this.cam.zoomTo(this.cam.scale - Math.sign(steps), p.x, p.y);
    };

    private centre(): Point {
        const [a, b] = [...this.pointers.values()];
        return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
    }

    private spread(): number {
        const [a, b] = [...this.pointers.values()];
        return b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
    }
}
