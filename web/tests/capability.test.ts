import { describe, it, expect } from "vitest";
import { canRun3D } from "@/lib/capability";

const ok = { webgl: true, reducedMotion: false, cores: 8, memoryGb: 8 };

describe("canRun3D", () => {
  it("runs on a capable device", () => expect(canRun3D(ok)).toBe(true));
  it("runs when the browser hides cores/memory", () => expect(canRun3D({ webgl: true, reducedMotion: false })).toBe(true));
  it("skips without WebGL", () => expect(canRun3D({ ...ok, webgl: false })).toBe(false));
  it("skips with reduced motion", () => expect(canRun3D({ ...ok, reducedMotion: true })).toBe(false));
  it("skips with data saver", () => expect(canRun3D({ ...ok, saveData: true })).toBe(false));
  it("skips on weak CPUs", () => expect(canRun3D({ ...ok, cores: 2 })).toBe(false));
  it("skips on low memory", () => expect(canRun3D({ ...ok, memoryGb: 2 })).toBe(false));
});
