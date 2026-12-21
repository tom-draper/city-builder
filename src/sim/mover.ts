/** Something following a list of tiles, with smooth movement between tile centres. */
export class Mover {
    path: number[];
    step = 0;
    /** Progress from the current tile to the next, 0 to 1. */
    t = 0;
    x = 0;
    y = 0;
    dx = 1;
    dy = 0;

    constructor(path: number[], private w: number) {
        this.path = path;
        this.face();
        this.place();
    }

    get tile(): number {
        return this.path[this.step];
    }

    get next(): number | undefined {
        return this.path[this.step + 1];
    }

    get done(): boolean {
        return this.step >= this.path.length - 1;
    }

    follow(path: number[]): void {
        this.path = path;
        this.step = 0;
        this.t = 0;
        this.face();
    }

    advance(pixels: number): void {
        if (this.done) return;
        this.t += pixels / 8;
        while (this.t >= 1 && !this.done) {
            this.t -= 1;
            this.step++;
            this.face();
        }
        if (this.done) this.t = 0;
        this.place();
    }

    private face(): void {
        const next = this.next;
        if (next === undefined) return;
        this.dx = (next % this.w) - (this.tile % this.w);
        this.dy = ((next / this.w) | 0) - ((this.tile / this.w) | 0);
    }

    private place(): void {
        const a = this.tile;
        const b = this.next ?? a;
        const ax = a % this.w;
        const ay = (a / this.w) | 0;
        this.x = (ax + ((b % this.w) - ax) * this.t) * 8 + 4;
        this.y = (ay + (((b / this.w) | 0) - ay) * this.t) * 8 + 4;
    }
}
