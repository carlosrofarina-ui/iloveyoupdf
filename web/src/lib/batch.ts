/** Batch mode: the same single-file tool applied to many files, a few at a time. */

/** Single-file tools where running each file independently makes sense. */
export const BATCH_TOOLS = new Set([
  "compress-pdf", "repair-pdf", "ocr-pdf", "pdf-to-pdfa",
  "word-to-pdf", "powerpoint-to-pdf", "excel-to-pdf", "html-to-pdf",
  "pdf-to-word", "pdf-to-powerpoint", "pdf-to-excel", "pdf-to-jpg", "extract-text",
  "rotate-pdf", "page-numbers", "watermark", "protect-pdf", "unlock-pdf",
]);

/** Most files in one batch; with concurrency 2 this keeps Stirling on an 8 GB VPS breathing. */
export const BATCH_MAX = Number(process.env.NEXT_PUBLIC_BATCH_MAX ?? 20);
export const BATCH_CONCURRENCY = 2;

export const isBatchTool = (id: string) => BATCH_TOOLS.has(id);

export type ItemState<R> =
  | { status: "queued" }
  | { status: "running"; pct: number }
  | { status: "done"; result: R }
  | { status: "error"; code: string };

/**
 * Runs `worker` over every item with at most `concurrency` in flight. A failing item (thrown error or
 * `{ error }`) is reported and the rest continue. Resolves with the final state of every item, in order.
 */
export async function runQueue<T, R>(
  items: T[],
  worker: (item: T, index: number, progress: (pct: number) => void) => Promise<R>,
  opts: { concurrency?: number; onUpdate?: (index: number, state: ItemState<R>) => void; signal?: AbortSignal } = {},
): Promise<ItemState<R>[]> {
  const limit = Math.max(1, opts.concurrency ?? BATCH_CONCURRENCY);
  const states: ItemState<R>[] = items.map(() => ({ status: "queued" }));
  const set = (i: number, s: ItemState<R>) => { states[i] = s; opts.onUpdate?.(i, s); };
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      if (opts.signal?.aborted) { set(i, { status: "error", code: "cancelled" }); continue; }
      set(i, { status: "running", pct: 0 });
      try {
        const result = await worker(items[i], i, (pct) => set(i, { status: "running", pct }));
        set(i, { status: "done", result });
      } catch (e) {
        set(i, { status: "error", code: e instanceof BatchError ? e.code : "upstream" });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return states;
}

export class BatchError extends Error {
  constructor(public code: string) { super(code); }
}

/** Checks a batch before it starts: count and per-file size (each file is one request). */
export function checkBatch(files: { size: number }[], maxMb: number, max = BATCH_MAX): string | null {
  if (files.length > max) return "too_many_files";
  if (files.some((f) => f.size > maxMb * 1048576)) return "too_large";
  return null;
}

/** File names unique inside a ZIP: "a.pdf", "a (2).pdf"… */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const k = n.toLowerCase();
    const c = (seen.get(k) ?? 0) + 1;
    seen.set(k, c);
    if (c === 1) return n;
    const dot = n.lastIndexOf(".");
    return dot > 0 ? `${n.slice(0, dot)} (${c})${n.slice(dot)}` : `${n} (${c})`;
  });
}
