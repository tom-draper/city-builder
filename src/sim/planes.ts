import type { Strip } from "../world/layout";
import { between } from "../world/random";

const APPROACH = 170;
const AIR_SPEED = 20;

type Stage = "landing" | "parked" | "leaving";

export class Plane {
    stage: Stage = "landing";
    /** Position along the runway axis in cells, 0 at the end it lands on. */
    along = -APPROACH;
    altitude = 20;
    speed = AIR_SPEED;
    done = false;
    readonly colour = Math.floor(Math.random() * 4);
    private wait = between(5, 14);
    private readonly length: number;

    constructor(readonly strip: Strip, private readonly forward: boolean) {
        this.length = strip.length;
    }

    /** Axis direction the nose points in. */
    get dir(): number {
        const sign = this.forward ? 1 : -1;
        return this.stage === "leaving" ? -sign : sign;
    }

    get x(): number {
        return this.strip.horizontal ? this.axis() : this.strip.x + this.strip.width / 2;
    }

    get y(): number {
        return this.strip.horizontal ? this.strip.y + this.strip.width / 2 : this.axis();
    }

    get grounded(): boolean {
        return this.altitude < 1;
    }

    update(dt: number): void {
        const stop = this.length - 6;
        if (this.stage === "landing") {
            const touchdown = 5;
            if (this.along < touchdown) {
                this.altitude = Math.min(20, (touchdown - this.along) * 0.16);
                this.along += this.speed * dt;
            } else {
                this.altitude = 0;
                // Braking that always brings the plane to rest at the far end, whatever the length.
                this.speed = Math.max(1.5, AIR_SPEED * Math.sqrt(Math.max(0, (stop - this.along) / (stop - touchdown))));
                this.along += this.speed * dt;
                if (this.along >= stop - 0.5) this.stage = "parked";
            }
        } else if (this.stage === "parked") {
            this.wait -= dt;
            if (this.wait <= 0) {
                this.stage = "leaving";
                this.speed = 0;
            }
        } else {
            const lift = 8;
            this.speed = Math.min(AIR_SPEED, this.speed + (AIR_SPEED ** 2 / (2 * (stop - lift))) * dt);
            this.along -= this.speed * dt;
            if (this.along < lift) this.altitude = Math.min(20, (lift - this.along) * 0.2);
            if (this.along < -APPROACH) this.done = true;
        }
    }

    private axis(): number {
        const start = this.strip.horizontal ? this.strip.x : this.strip.y;
        return this.forward ? start + this.along : start + this.length - this.along;
    }
}
