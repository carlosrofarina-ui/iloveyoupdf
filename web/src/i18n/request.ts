import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";

type Tree = { [k: string]: unknown };
const isTree = (v: unknown): v is Tree => typeof v === "object" && v !== null && !Array.isArray(v);
/** Missing keys (e.g. a newer tool not yet translated) fall back to English instead of breaking the page. */
const withFallback = (base: Tree, own: Tree): Tree =>
  Object.fromEntries(Object.entries(base).map(([k, v]) => [k, isTree(v) && isTree(own[k]) ? withFallback(v, own[k]) : own[k] ?? v]));

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const own = (await import(`../../messages/${locale}.json`)).default as Tree;
  if (locale === "en") return { locale, messages: own };
  const en = (await import("../../messages/en.json")).default as Tree;
  return { locale, messages: withFallback(en, own) };
});
