import { type Camera } from "./render/camera";
import type { Preview } from "./render/scene";
import { brushOrigin, fillCells, type Point, rectCells, strokeCells } from "./world/brush";
import { type Stamp, stampOrigin } from "./world/stamp";
import type { World } from "./world/world";

export type Mode = "brush" | "box" | "fill" | "stamp";

/** `stamp` is the piece being placed, or null while waiting for one to be copied. */
export type Tool = { ink: string | null; size: number; mode: Mode; stamp: { piece: Stamp; image: HTMLCanvasElement } | null };

type Actions = {
    paint(cells: Set<number>): void;
    place(piece: Stamp, origin: Point): void;
    copy(from: Point, to: Point): void;
    finish(): void;
    abandon(): void;
    pickUp(at: Point): void;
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
    private mouse: Point | null = null;
    private wheel = 0;
    spaceHeld = false;

    constructor(private el: HTMLCanvasElement, private cam: Camera, private world: World, private tool: Tool, private act: Actions) {
        el.addEventListener("pointerdown", this.down);
        el.addEventListener("pointermove", this.move);
        el.addEventListener("pointerup", this.up);
        el.addEventListener("pointercancel", this.cancelled);
        el.addEventListener("pointerleave", () => (this.hover = this.mouse = null));
        el.addEventListener("wheel", this.onWheel, { passive: false });
        el.addEventListener("contextmenu", (e) => e.preventDefault());
    }

    /** True in the middle of a brush stroke. */
    get painting(): boolean {
        return this.drag?.kind === "paint";
    }

    /** Where the pointer rests, in device pixels, unless it is busy or a finger. */
    get resting(): Point | null {
        return this.drag ? null : this.mouse;
    }

    get preview(): Preview | null {
        const { ink, stamp, mode } = this.tool;
        if (this.drag?.kind === "box") {
            const { start: a, last: b } = this.drag;
            return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1, ink: mode === "stamp" ? "#ffffff44" : ink };
        }
        if (!this.hover || this.drag?.kind === "pan" || this.drag?.kind === "pinch") return null;
        if (mode === "stamp" && stamp) return { ...stampOrigin(stamp.piece, this.hover), w: stamp.piece.w, h: stamp.piece.h, ink: stamp.image };
        const size = this.tool.mode === "brush" ? this.tool.size : 1;
        return { ...brushOrigin(this.hover, size), w: size, h: size, ink: mode === "stamp" ? "#ffffff44" : ink };
    }

    private device(e: MouseEvent): Point {
        const ratio = this.el.width / this.el.clientWidth;
        return { x: e.clientX * ratio, y: e.clientY * ratio };
    }

    private cell(p: Point): Point {
        const at = this.cam.toCell(p.x, p.y);
        return { x: Math.floor(at.x), y: Math.floor(at.y) };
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
        const at = this.cell(p);
        if (e.altKey) {
            if (this.world.inside(at.x, at.y)) this.act.pickUp(at);
        } else if (this.tool.mode === "fill") {
            this.act.paint(fillCells(this.world, at));
            this.act.finish();
        } else if (this.tool.mode === "stamp" && this.tool.stamp) {
            const { piece } = this.tool.stamp;
            this.act.place(piece, stampOrigin(piece, at));
            this.act.finish();
        } else if (this.tool.mode !== "brush") {
            this.drag = { kind: "box", id: e.pointerId, start: at, last: at };
        } else {
            this.drag = { kind: "paint", id: e.pointerId, start: at, last: at, button: e.button };
            this.act.paint(strokeCells(this.world, at, at, this.tool.size));
        }
    };

    private readonly move = (e: PointerEvent) => {
        const p = this.device(e);
        this.hover = e.pointerType === "touch" ? null : this.cell(p);
        this.mouse = this.hover && p;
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
        const to = this.cell(p);
        if (drag.kind === "paint") {
            // The browser hands over one move per frame, but keeps every position the
            // pointer passed through, so a quick curve stays a curve.
            const path = e.shiftKey ? [] : (e.getCoalescedEvents?.() ?? []).map((c) => this.cell(this.device(c)));
            if (e.shiftKey) {
                if (Math.abs(to.x - drag.start.x) > Math.abs(to.y - drag.start.y)) to.y = drag.start.y;
                else to.x = drag.start.x;
            } else {
                drag.start = to;
            }
            const cells = new Set<number>();
            let from = drag.last;
            for (const step of [...path, to]) {
                if (step.x === from.x && step.y === from.y && cells.size > 0) continue;
                for (const i of strokeCells(this.world, from, step, this.tool.size)) cells.add(i);
                from = step;
            }
            this.act.paint(cells);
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
        if (drag.kind === "box") {
            if (this.tool.mode === "stamp") this.act.copy(drag.start, drag.last);
            else this.act.paint(rectCells(this.world, drag.start, drag.last));
        }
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
        this.cam.zoomBy(-steps, p.x, p.y);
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
