const pad = (n: number) => String(n).padStart(2, "0");

/** iloveyoupdf.org-YYYY-MM-DD_HH-MM-SS (local time). */
export function stamp(d: Date): string {
  return `iloveyoupdf.org-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

/** Single PDF name, or batch names (…-01.pdf, …-02.pdf) plus the ZIP name. */
export function outputNames(d: Date, count: number, batch: boolean): { files: string[]; zip?: string } {
  const s = stamp(d);
  if (!batch || count <= 1) return { files: [`${s}.pdf`] };
  return { files: Array.from({ length: count }, (_, i) => `${s}-${pad(i + 1)}.pdf`), zip: `${s}.zip` };
}
