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
/** messages/<l>.json + messages/v2/<l>.json (strings for the v2 server features live in their own files). */
const load = async (l: string): Promise<Tree> =>
  merge((await import(`../../messages/${l}.json`)).default as Tree, (await import(`../../messages/v2/${l}.json`)).default as Tree);

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const own = await load(locale);
  if (locale === "en") return { locale, messages: own };
  const en = await load("en");
  return { locale, messages: withFallback(en, own) };
});
