import { getTranslations } from "next-intl/server";
import { SITE_NAME } from "@/lib/seo";
import { OG_SIZE, ogImage, ogLocale } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = SITE_NAME;

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale: ogLocale(locale) });
  return ogImage(t("seo.ogTagline"), "PDF · merge · compress · convert · sign");
}
