import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/JsonLd";
import { pageMetadata } from "@/lib/meta";
import { latestApk } from "@/lib/release";
import { mobileApp, organization, website } from "@/lib/structured";
import { ToolBrowser } from "@/components/ToolBrowser";
import { Featured } from "@/components/Featured";
import { Hero3D } from "@/components/hero/Hero3D";
import { Benefits, Faq, HowItWorks, Showcase } from "@/components/HomeSections";

// Revalidated hourly so the APK link follows the newest release
export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return pageMetadata({ locale, title: t("title"), description: t("description") });
}

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
  const meta = await getTranslations("meta");
  const seo = await getTranslations("seo");
  const apk = await latestApk();
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="hero-grid relative grid lg:grid-cols-2 items-center gap-4 pt-8 sm:pt-12 pb-6 lg:min-h-[600px]">
        <div className="relative z-10">
          <h1 className="hero-title font-display font-extrabold text-[2.6rem] leading-[1.02] sm:text-7xl tracking-tight text-balance">
            {t("headline")}
          </h1>
          <p className="mt-5 text-lg sm:text-xl leading-relaxed text-ink/80 dark:text-white/75 max-w-[60ch]">{t("sub")}</p>
        </div>
        <Hero3D />
      </section>
      <Featured />
      <ToolBrowser />
      <HowItWorks />
      <Benefits />
      <Showcase />
      <Faq />
      <JsonLd data={organization()} />
      <JsonLd data={website(locale, meta("description"))} />
      <JsonLd data={mobileApp(seo("appDesc"), apk.url)} />
    </div>
  );
}
