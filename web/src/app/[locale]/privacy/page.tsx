import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TextPage } from "@/components/TextPage";

type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale, namespace: "pages.privacy" }))("title") };
}
export default async function Page({ params }: P) {
  return <TextPage locale={(await params).locale} page="privacy" />;
}
