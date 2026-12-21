import type { Clock } from "../sim/clock";
import { hash } from "../world/random";

const W = 144;
const H = 26;

/** Top and horizon colours of the sky through the day. */
const SKY: [number, string, string][] = [
    [0, "#141c4a", "#26336e"],
    [4.6, "#1b2459", "#3a3f82"],
    [6, "#6a62a8", "#f2a08a"],
    [7.2, "#7fb6e6", "#ffdca8"],
    [9, "#59b1ec", "#bfe6f7"],
    [16.5, "#59b1ec", "#c9e8f2"],
    [18.6, "#7a8fd0", "#ffc27a"],
    [19.8, "#5a4a94", "#f0836a"],
    [21, "#1f2760", "#474488"],
    [24, "#141c4a", "#26336e"],
];

const HILLS = ["#5fae48", "#4a9a45", "#c98434", "#e9f1f8"];

/** The day laid out from midnight to midnight, with the sun or moon marking the hour. */
export class SkyStrip {
    private readonly ctx: CanvasRenderingContext2D;
    private readonly backdrop = document.createElement("canvas");
    private season = -1;

    constructor(canvas: HTMLCanvasElement) {
        this.ctx = canvas.getContext("2d")!;
        this.backdrop.width = W;
        this.backdrop.height = H;
    }

    draw(clock: Clock): void {
        if (clock.season !== this.season) this.paintBackdrop((this.season = clock.season));
        const { ctx } = this;
        ctx.drawImage(this.backdrop, 0, 0);
        const { hour } = clock;
        const x = Math.round((hour / 24) * (W - 9)) + 4;
        const day = hour >= 5.5 && hour < 20.5;
        const t = day ? (hour - 5.5) / 15 : ((hour + 3.5) % 24) / 9;
        const y = Math.round(18 - Math.sin(t * Math.PI) * 12);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(x, 0, 1, H);
        const disc = (r: number, colour: string, cx = x, cy = y) => {
            ctx.fillStyle = colour;
            ctx.fillRect(cx - r + 1, cy - r, r * 2 - 1, r * 2 + 1);
            ctx.fillRect(cx - r, cy - r + 1, r * 2 + 1, r * 2 - 1);
        };
        if (day) {
            disc(4, "#fff3c4");
            disc(3, "#ffc93d");
        } else {
            disc(4, "#8d97d8");
            disc(3, "#f3f1e2");
            ctx.fillStyle = "#c9cbe0";
            ctx.fillRect(x - 1, y - 1, 2, 2);
            ctx.fillRect(x + 1, y + 1, 1, 1);
        }
    }

    private paintBackdrop(season: number): void {
        const ctx = this.backdrop.getContext("2d")!;
        for (let x = 0; x < W; x += 2) {
            const hour = (x / W) * 24;
            let i = 0;
            while (SKY[i + 1][0] <= hour) i++;
            const g = ctx.createLinearGradient(0, 0, 0, H);
            const t = (hour - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]);
            g.addColorStop(0, blend(SKY[i][1], SKY[i + 1][1], t));
            g.addColorStop(1, blend(SKY[i][2], SKY[i + 1][2], t));
            ctx.fillStyle = g;
            ctx.fillRect(x, 0, 2, H);
            if ((hour < 5 || hour > 21) && hash(x, 0, 95) < 0.6) {
                ctx.fillStyle = "#dfe4ff";
                ctx.fillRect(x, Math.floor(hash(x, 1, 95) * 15) + 1, 1, 1);
            }
        }
        for (let x = 0; x < W; x++) {
            const night = Math.max(0, Math.abs(x / W - 0.5) - 0.28) * 4.5;
            const top = Math.round(21 + Math.sin(x / 13) * 1.6 + Math.sin(x / 5 + 2) * 0.8);
            ctx.fillStyle = blend(HILLS[season], "#1a2456", Math.min(0.72, night));
            ctx.fillRect(x, top, 1, H - top);
        }
    }
}

function blend(a: string, b: string, t: number): string {
    const [x, y] = [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)];
    const c = (s: number) => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t);
    return `rgb(${c(16)},${c(8)},${c(0)})`;
}
