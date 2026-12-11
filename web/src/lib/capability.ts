export type DeviceInfo = {
  webgl: boolean;
  reducedMotion: boolean;
  cores?: number;
  memoryGb?: number;
  saveData?: boolean;
};

/** Whether the home hero should load its WebGL scene or stay on the static fallback. */
export function canRun3D(d: DeviceInfo): boolean {
  if (!d.webgl || d.reducedMotion || d.saveData) return false;
  if (d.cores !== undefined && d.cores < 4) return false;
  if (d.memoryGb !== undefined && d.memoryGb < 4) return false;
  return true;
}
