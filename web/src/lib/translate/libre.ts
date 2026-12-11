/** Client for the internal LibreTranslate service (pt, en, es only). */
export const TRANSLATE_LANGS = ["pt", "en", "es"] as const;
export type Lang = (typeof TRANSLATE_LANGS)[number];
export const isLang = (v: unknown): v is Lang => typeof v === "string" && (TRANSLATE_LANGS as readonly string[]).includes(v);

export class TranslateError extends Error {
  constructor(public code: "unavailable" | "upstream") { super(code); }
}

const base = () => (process.env.LIBRETRANSLATE_URL ?? "http://libretranslate:5000").replace(/\/$/, "");
/** Max characters per request: keeps each LibreTranslate call short. */
export const CHUNK_CHARS = 4000;

/** Splits texts into consecutive batches whose total length stays under `limit`. */
export function batches(texts: string[], limit = CHUNK_CHARS): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  let len = 0;
  for (const t of texts) {
    if (cur.length && len + t.length > limit) { out.push(cur); cur = []; len = 0; }
    cur.push(t);
    len += t.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Translates every text, preserving order. Empty strings pass through untouched. */
export async function translateTexts(texts: string[], source: Lang | "auto", target: Lang, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const result = [...texts];
  const idx = texts.map((t, i) => (t.trim() ? i : -1)).filter((i) => i >= 0);
  if (!idx.length || source === target) return result;
  let at = 0;
  for (const batch of batches(idx.map((i) => texts[i]))) {
    let res: Response;
    try {
      res = await fetchImpl(base() + "/translate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: batch, source, target, format: "text", ...(process.env.LIBRETRANSLATE_API_KEY ? { api_key: process.env.LIBRETRANSLATE_API_KEY } : {}) }),
        signal: AbortSignal.timeout(Number(process.env.TRANSLATE_TIMEOUT_MS ?? 120_000)),
      });
    } catch {
      throw new TranslateError("unavailable");
    }
    if (!res.ok) throw new TranslateError("upstream");
    const body = (await res.json()) as { translatedText?: string | string[] };
    const tr = Array.isArray(body.translatedText) ? body.translatedText : [body.translatedText ?? ""];
    if (tr.length !== batch.length) throw new TranslateError("upstream");
    tr.forEach((t, k) => (result[idx[at + k]] = t));
    at += batch.length;
  }
  return result;
}
