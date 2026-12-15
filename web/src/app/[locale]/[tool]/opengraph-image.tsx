import { getTranslations } from "next-intl/server";
import { getTool } from "@/lib/tools";
import { OG_SIZE, ogImage, ogLocale } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "iloveyoupdf";

export default async function Image({ params }: { params: Promise<{ locale: string; tool: string }> }) {
  const { locale, tool } = await params;
  const t = await getTranslations({ locale: ogLocale(locale) });
  return ogImage(getTool(tool) ? t(`tools.${tool}.name`) : "iloveyoupdf", t("seo.ogTagline"));
}
