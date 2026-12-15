import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TextPage } from "@/components/TextPage";
import { pageMetadata } from "@/lib/meta";
import { BRAND } from "@/lib/seo";

type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "pages.terms" });
  return pageMetadata({ locale, path: "/terms", title: `${t("title")} · ${BRAND}`, description: (t.raw("body") as string[]).join(" ") });
}
export default async function Page({ params }: P) {
  return <TextPage locale={(await params).locale} page="terms" />;
}
