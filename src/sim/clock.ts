export const SEASONS = ["Spring", "Summer", "Autumn", "Winter"] as const;

/** Real seconds per in-game day at normal speed. */
const DAY_SECONDS = 240;
const DAYS_PER_SEASON = 2;

export class Clock {
    hour = 9;
    /** Position in the year from 0 to 4, one unit per season. */
    year = 0.5;
    private seasonJump = 0;

    advance(dt: number): void {
        const days = dt / DAY_SECONDS;
        this.hour = (this.hour + days * 24) % 24;
        this.year = (this.year + days / DAYS_PER_SEASON) % 4;
    }

    /** Eases any requested season change. Runs even while paused. */
    settle(realDt: number): void {
        if (this.seasonJump <= 0) return;
        const step = Math.min(this.seasonJump, realDt * 0.5);
        this.seasonJump -= step;
        this.year = (this.year + step) % 4;
    }

    get season(): number {
        return Math.floor(this.year) % 4;
    }

    goToSeason(season: number): void {
        if (season === this.season && !this.changing) return;
        this.seasonJump = (season + 0.4 - this.year + 4) % 4;
    }

    get changing(): boolean {
        return this.seasonJump > 0;
    }

    /** 0 in full daylight, 1 in the dead of night. */
    get darkness(): number {
        const h = this.hour;
        if (h < 5 || h >= 21) return 1;
        if (h < 7) return (7 - h) / 2;
        if (h >= 18.5) return (h - 18.5) / 2.5;
        return 0;
    }

    /** How busy the streets are, peaking at rush hour. */
    get activity(): number {
        const h = this.hour;
        const peak = (centre: number, width: number) => Math.exp(-(((h - centre) / width) ** 2));
        return Math.min(1, 0.12 + 0.55 * peak(13, 5) + 0.45 * peak(8.5, 1.4) + 0.5 * peak(17.5, 1.8));
    }
}
