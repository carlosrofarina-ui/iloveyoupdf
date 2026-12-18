import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";

type Tree = { [k: string]: unknown };
const isTree = (v: unknown): v is Tree => typeof v === "object" && v !== null && !Array.isArray(v);
/** Missing keys (e.g. a newer tool not yet translated) fall back to English instead of breaking the page. */
const withFallback = (base: Tree, own: Tree): Tree =>
  Object.fromEntries(Object.entries(base).map(([k, v]) => [k, isTree(v) && isTree(own[k]) ? withFallback(v, own[k]) : own[k] ?? v]));

/** Deep-merges `extra` into `base` (extra wins). */
export const merge = (base: Tree, extra: Tree): Tree => {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(extra)) out[k] = isTree(v) && isTree(out[k]) ? merge(out[k] as Tree, v) : v;
  return out;
};
/** Extra message folders merged over messages/<l>.json: each server feature keeps its strings in its own files. */
export const OVERLAYS = ["v2", "accounts", "integrations", "seo", "v4", "forms", "sigedit", "live", "invoice", "security", "danfe", "sanitize", "convert", "clean", "cad"];
const load = async (l: string): Promise<Tree> => {
  let out = (await import(`../../messages/${l}.json`)).default as Tree;
  for (const dir of OVERLAYS) {
    try {
      out = merge(out, (await import(`../../messages/${dir}/${l}.json`)).default as Tree);
    } catch {
      // overlay not present for this build
    }
  }
  return out;
};

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const own = await load(locale);
  if (locale === "en") return { locale, messages: own };
  const en = await load("en");
  return { locale, messages: withFallback(en, own) };
});
