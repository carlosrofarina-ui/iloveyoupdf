import { getTranslations, setRequestLocale } from "next-intl/server";
import { ToolBrowser } from "@/components/ToolBrowser";
import { Featured } from "@/components/Featured";
import { Hero3D } from "@/components/hero/Hero3D";
import { Benefits, Faq, HowItWorks, Showcase } from "@/components/HomeSections";

// Revalidated hourly so the APK link follows the newest release
export const revalidate = 3600;

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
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
    </div>
  );
}
