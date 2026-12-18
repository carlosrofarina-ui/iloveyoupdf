import type { Metadata } from "next";
import { SITE_NAME, alternates, clip, DESC_MAX, TITLE_MAX } from "@/lib/seo";

const OG_LOCALE = (l: string) => l.replace("-", "_");

/**
 * Metadata shared by every public page: absolute title (≤ 60), description (≤ 155), canonical,
 * hreflang for all locales + x-default, Open Graph and Twitter Card.
 * `image` is the locale-less path of a generated Open Graph image (e.g. "/merge-pdf/opengraph-image").
 */
export function pageMetadata({ locale, path = "", title, description, image = "/opengraph-image" }: { locale: string; path?: string; title: string; description: string; image?: string }): Metadata {
  const t = [...title].length > TITLE_MAX ? clip(title, TITLE_MAX) : title;
  const d = clip(description, DESC_MAX);
  const alt = alternates(locale, path);
  const img = { url: `/${locale}${image}`, width: 1200, height: 630, alt: t };
  return {
    title: { absolute: t },
    description: d,
    alternates: alt,
    openGraph: { type: "website", siteName: SITE_NAME, title: t, description: d, url: alt.canonical, locale: OG_LOCALE(locale), images: [img] },
    twitter: { card: "summary_large_image", title: t, description: d, images: [img.url] },
  };
}
