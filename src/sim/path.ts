export type StepCost = (to: number, from: number, dx: number, dy: number) => number;

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/** A* over the tile grid. Buffers are reused between searches, so frequent trips stay cheap. */
export class PathFinder {
    private g: Float32Array;
    private parent: Int32Array;
    private stamp: Uint32Array;
    private closed: Uint32Array;
    private run = 0;
    private heap: number[] = [];
    private priority: number[] = [];

    constructor(private w: number, private h: number) {
        const n = w * h;
        this.g = new Float32Array(n);
        this.parent = new Int32Array(n);
        this.stamp = new Uint32Array(n);
        this.closed = new Uint32Array(n);
    }

    /**
     * Returns tile indices from start to goal inclusive, or null when unreachable.
     * `cost` must be at least 1 for a tile that can be entered, and Infinity otherwise.
     */
    find(start: number, goal: number, cost: StepCost, maxVisited = Infinity): number[] | null {
        const { w, h, g, parent, stamp, closed } = this;
        const run = ++this.run;
        const gx = goal % w;
        const gy = (goal / w) | 0;
        this.heap.length = 0;
        this.priority.length = 0;
        g[start] = 0;
        parent[start] = -1;
        stamp[start] = run;
        this.push(start, 0);
        let visited = 0;
        while (this.heap.length > 0) {
            const i = this.pop();
            if (closed[i] === run) continue;
            closed[i] = run;
            if (i === goal) {
                const path: number[] = [];
                for (let at = goal; at >= 0; at = parent[at]) path.push(at);
                return path.reverse();
            }
            if (++visited > maxVisited) return null;
            const x = i % w;
            const y = (i / w) | 0;
            for (let d = 0; d < 4; d++) {
                const nx = x + DX[d];
                const ny = y + DY[d];
                if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                const j = ny * w + nx;
                if (closed[j] === run) continue;
                const step = cost(j, i, DX[d], DY[d]);
                if (step === Infinity) continue;
                const total = g[i] + step;
                if (stamp[j] === run && total >= g[j]) continue;
                g[j] = total;
                parent[j] = i;
                stamp[j] = run;
                this.push(j, total + Math.abs(nx - gx) + Math.abs(ny - gy));
            }
        }
        return null;
    }

    private push(node: number, p: number): void {
        const { heap, priority } = this;
        let i = heap.length;
        heap.push(node);
        priority.push(p);
        while (i > 0) {
            const up = (i - 1) >> 1;
            if (priority[up] <= p) break;
            heap[i] = heap[up];
            priority[i] = priority[up];
            i = up;
        }
        heap[i] = node;
        priority[i] = p;
    }

    private pop(): number {
        const { heap, priority } = this;
        const top = heap[0];
        const node = heap.pop()!;
        const p = priority.pop()!;
        const n = heap.length;
        if (n > 0) {
            let i = 0;
            for (;;) {
                let c = i * 2 + 1;
                if (c >= n) break;
                if (c + 1 < n && priority[c + 1] < priority[c]) c++;
                if (priority[c] >= p) break;
                heap[i] = heap[c];
                priority[i] = priority[c];
                i = c;
            }
            heap[i] = node;
            priority[i] = p;
        }
        return top;
    }
}
