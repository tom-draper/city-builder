import { beforeEach } from "vitest";

/** The town runs on chance. The same chance every time, so a failure can be run again. */
beforeEach(() => {
    let state = 1;
    Math.random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
});
