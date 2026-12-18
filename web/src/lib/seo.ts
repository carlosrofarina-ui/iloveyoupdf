import { LOCALE_CODES } from "@/i18n/locales";

export const SITE_NAME = "I Love You PDF";
export const BRAND = "iloveyoupdf";
export const DEFAULT_LOCALE = "pt-BR";
export const TITLE_MAX = 60;
export const DESC_MAX = 155;


/** Public origin used in canonical, hreflang, sitemap and Open Graph (no trailing slash). */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.SITE_URL || "https://iloveyoupdf.org").trim();
  return raw.replace(/\/+$/, "");
}

/** Absolute URL for a path on the public origin. */
export const abs = (path: string, base = siteUrl()) => `${base}${path.startsWith("/") ? path : `/${path}`}`;

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
/** True when the request host is a bare IP (v4 or v6), with or without port. */
export function isIpHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return true; // [::1]:3000
  const name = h.replace(/:\d+$/, "");
  return IPV4.test(name) || (name.includes(":") && /^[0-9a-f:]+$/.test(name));
}

/** Pages served from an IP (or with SEO_NOINDEX=1) must not be indexed in place of the domain. */
export const shouldNoindex = (host: string | null | undefined, env: Record<string, string | undefined> = process.env) =>
  env.SEO_NOINDEX === "1" || isIpHost(host);

/** canonical + hreflang (every locale and x-default) for a locale-less path such as "" or "/merge-pdf". */
export function alternates(locale: string, path = "") {
  const languages: Record<string, string> = Object.fromEntries(LOCALE_CODES.map((l) => [l, abs(`/${l}${path}`)]));
  languages["x-default"] = abs(`/${DEFAULT_LOCALE}${path}`);
  return { canonical: abs(`/${locale}${path}`), languages };
}

/** "<name> — <tagline> · brand" if it fits in 60 chars, else shorter fallbacks. */
export function toolTitle(name: string, tagline: string): string {
  for (const t of [`${tagline} · ${BRAND}`, `${name} · ${BRAND}`, name]) if ([...t].length <= TITLE_MAX) return t;
  return [...name].slice(0, TITLE_MAX - 1).join("") + "…";
}

/** Shortens at a word boundary to at most `max` characters. */
export function clip(text: string, max = DESC_MAX): string {
  const chars = [...text.trim()];
  if (chars.length <= max) return chars.join("");
  const cut = chars.slice(0, max - 1).join("");
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:—-]+$/, "")}…`;
}

/** JSON for a <script type="application/ld+json">: "<" escaped so text cannot close the tag. */
export const ldJson = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

/** Private or per-user areas, under every locale prefix (robots rules are prefixes: "s/" so /split-pdf stays allowed). */
export const PRIVATE = ["files", "history", "sign-requests", "s/", "send/", "login", "register", "forgot-password", "reset-password", "verify-email"];

/** Adds `X-Robots-Tag: noindex` to a response when the request came in through an IP (see middleware). */
export function markNoindex<R extends { headers: Headers }>(res: R, headers: Headers, env: Record<string, string | undefined> = process.env): R {
  if (shouldNoindex(headers.get("x-forwarded-host") ?? headers.get("host"), env)) res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}
