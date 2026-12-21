import { describe, expect, it } from "vitest";
import { Camera } from "./camera";

describe("Camera", () => {
    it("keeps the point under the cursor still while zooming", () => {
        const cam = new Camera(1536, 960);
        cam.resize(800, 600);
        cam.zoomTo(3);
        const before = cam.toCell(500, 200);
        cam.zoomTo(6, 500, 200);
        const after = cam.toCell(500, 200);
        expect(after.x).toBeCloseTo(before.x, 0);
        expect(after.y).toBeCloseTo(before.y, 0);
    });

    it("never loses the map off screen", () => {
        const cam = new Camera(1536, 960);
        cam.resize(800, 600);
        cam.zoomTo(2);
        cam.panBy(1e6, 1e6);
        const at = cam.toCell(400, 300);
        expect(at.x).toBeGreaterThanOrEqual(0);
        expect(at.y).toBeGreaterThanOrEqual(0);
    });
});
