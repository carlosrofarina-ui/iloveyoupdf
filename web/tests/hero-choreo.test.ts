import { describe, it, expect } from "vitest";
import { ACTS, CYCLE, actAt, sheetPose } from "@/lib/hero/choreo";

describe("hero choreography", () => {
  it("loops through fan → merge → split → compress", () => {
    expect(ACTS).toEqual(["fan", "merge", "split", "compress"]);
    expect(actAt(0)).toBe("fan");
    expect(actAt(CYCLE / 4 + 0.1)).toBe("merge");
    expect(actAt(CYCLE / 2 + 0.1)).toBe("split");
    expect(actAt((3 * CYCLE) / 4 + 0.1)).toBe("compress");
    expect(actAt(CYCLE + 0.1)).toBe("fan");
  });

  it("merge gathers every sheet into one tight stack at the centre", () => {
    for (let i = 0; i < 7; i++) {
      const p = sheetPose(i, 7, "merge", 0);
      expect(Math.abs(p.x)).toBeLessThan(0.05);
      expect(Math.abs(p.y)).toBeLessThan(0.05);
    }
  });

  it("split sends half the sheets left and half right", () => {
    const xs = Array.from({ length: 6 }, (_, i) => sheetPose(i, 6, "split", 0).x);
    expect(xs.filter((x) => x < -0.5).length).toBe(3);
    expect(xs.filter((x) => x > 0.5).length).toBe(3);
  });

  it("compress squeezes sheets thinner than in the fan", () => {
    expect(sheetPose(2, 7, "compress", 0).sy).toBeLessThan(sheetPose(2, 7, "fan", 0).sy);
  });

  it("scroll folds any act back into the merged stack", () => {
    const p = sheetPose(3, 7, "fan", 0, 1);
    expect(Math.abs(p.x)).toBeLessThan(0.05);
  });
});
