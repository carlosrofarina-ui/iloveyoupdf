/**
 * The hero's "living document": printed sheets act out what the tools do, on a loop.
 * fan (the documents you bring) → merge (one PDF) → split (two halves) → compress (thinner sheets).
 * Pure functions so the motion is testable and the WebGL scene only lerps toward these targets.
 */
export const ACTS = ["fan", "merge", "split", "compress"] as const;
export type Act = (typeof ACTS)[number];
/** Seconds for the whole loop. */
export const CYCLE = 16;

export function actAt(seconds: number): Act {
  const k = Math.floor((((seconds % CYCLE) + CYCLE) % CYCLE) / (CYCLE / ACTS.length));
  return ACTS[k];
}

export type Pose = { x: number; y: number; z: number; rx: number; ry: number; rz: number; sy: number };

/**
 * Target pose of sheet i (of n) in an act. t drifts the fan slowly; scroll (0..1) folds everything
 * back into the merged stack as the hero leaves the screen.
 */
export function sheetPose(i: number, n: number, act: Act, t: number, scroll = 0): Pose {
  const a = (i / n) * Math.PI * 2 + t * 0.15;
  const depth = -i * 0.28;
  let p: Pose;
  switch (act) {
    case "fan":
      p = { x: Math.cos(a) * 1.9, y: Math.sin(a) * 1.0, z: depth, rx: 0.15, ry: Math.cos(a) * 0.55, rz: Math.sin(a) * 0.35, sy: 1 };
      break;
    case "merge":
      p = { x: 0, y: 0, z: -i * 0.06, rx: 0, ry: 0, rz: (i % 2 ? 1 : -1) * 0.03 * i, sy: 1 };
      break;
    case "split": {
      const side = i % 2 ? 1 : -1;
      p = { x: side * 1.25, y: 0.1 - Math.floor(i / 2) * 0.05, z: -Math.floor(i / 2) * 0.12, rx: 0, ry: -side * 0.35, rz: side * 0.08, sy: 1 };
      break;
    }
    case "compress":
      p = { x: 0, y: -0.05 * i, z: -i * 0.03, rx: 0.5, ry: 0, rz: 0, sy: 0.55 };
      break;
  }
  const s = Math.min(1, Math.max(0, scroll * 1.6));
  if (s > 0) {
    const m = sheetPose(i, n, "merge", t);
    const mix = (u: number, v: number) => u + (v - u) * s;
    p = { x: mix(p.x, m.x), y: mix(p.y, m.y), z: mix(p.z, m.z), rx: mix(p.rx, m.rx), ry: mix(p.ry, m.ry), rz: mix(p.rz, m.rz), sy: mix(p.sy, m.sy) };
  }
  return p;
}
