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

    /** Starts a new path, from partway along it if the first few tiles are only there to trail over. */
    follow(path: number[], step = 0): void {
        this.path = path;
        this.step = step;
        this.t = 0;
        this.face();
        this.place();
    }

    advance(cells: number): void {
        if (this.done) return;
        this.t += cells;
        while (this.t >= 1 && !this.done) {
            this.t -= 1;
            this.step++;
            this.face();
        }
        if (this.done) this.t = 0;
        this.place();
    }

    /** Where something `behind` cells back along the path is, with corners rounded so diagonals look natural. */
    trail(behind: number): { x: number; y: number } {
        const s = this.step + this.t - behind;
        const a = this.sample(s - 0.8);
        const b = this.sample(s);
        const c = this.sample(s + 0.8);
        return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
    }

    private sample(at: number): { x: number; y: number } {
        const s = Math.max(0, Math.min(this.path.length - 1, at));
        const a = this.path[Math.floor(s)];
        const b = this.path[Math.min(this.path.length - 1, Math.floor(s) + 1)];
        const f = s % 1;
        const [ax, ay] = [a % this.w, (a / this.w) | 0];
        return { x: ax + ((b % this.w) - ax) * f + 0.5, y: ay + (((b / this.w) | 0) - ay) * f + 0.5 };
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
        this.x = ax + ((b % this.w) - ax) * this.t + 0.5;
        this.y = ay + (((b / this.w) | 0) - ay) * this.t + 0.5;
    }
}
