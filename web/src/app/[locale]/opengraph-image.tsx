import { getTranslations } from "next-intl/server";
import { OG_SIZE, ogImage, ogLocale } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "iloveyoupdf";

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale: ogLocale(locale) });
  return ogImage(t("seo.ogTagline"), "PDF · merge · compress · convert · sign");
}
