const PAD = 120;
export const MAX_SCALE = 40;

/** Maps drawn pixels to device pixels. Scales are whole numbers, so they stay square and sharp. */
export class Camera {
    scale = 2;
    /** Drawn pixel at the centre of the view. */
    x: number;
    y: number;
    w = 1;
    h = 1;

    constructor(private mapW: number, private mapH: number) {
        this.x = mapW / 2;
        this.y = mapH / 2;
    }

    resize(w: number, h: number): void {
        this.w = w;
        this.h = h;
        this.clamp();
    }

    /** Device position of the map's top-left corner. */
    get left(): number {
        return Math.round(this.w / 2 - this.x * this.scale);
    }

    get top(): number {
        return Math.round(this.h / 2 - this.y * this.scale);
    }

    toCell(dx: number, dy: number): { x: number; y: number } {
        return { x: (dx - this.left) / this.scale, y: (dy - this.top) / this.scale };
    }

    panBy(dx: number, dy: number): void {
        this.x -= dx / this.scale;
        this.y -= dy / this.scale;
        this.clamp();
    }

    /** Changes scale while keeping the drawing under a device point where it is. */
    zoomTo(scale: number, dx = this.w / 2, dy = this.h / 2): void {
        const next = Math.max(1, Math.min(MAX_SCALE, Math.round(scale)));
        if (next === this.scale) return;
        const at = this.toCell(dx, dy);
        this.scale = next;
        this.x = at.x - (dx - this.w / 2) / next;
        this.y = at.y - (dy - this.h / 2) / next;
        this.clamp();
    }

    /** One notch in or out. Notches grow with the scale, so each feels about the same. */
    zoomBy(direction: number, dx?: number, dy?: number): void {
        const notch = Math.max(1, Math.round(this.scale * (direction > 0 ? 0.2 : 1 / 6)));
        this.zoomTo(this.scale + Math.sign(direction) * notch, dx, dy);
    }

    private clamp(): void {
        const limit = (at: number, size: number, view: number) => {
            const half = view / this.scale / 2;
            const pad = PAD / this.scale;
            const low = half - pad;
            const high = size - half + pad;
            return low > high ? size / 2 : Math.max(low, Math.min(high, at));
        };
        this.x = limit(this.x, this.mapW, this.w);
        this.y = limit(this.y, this.mapH, this.h);
    }
}
