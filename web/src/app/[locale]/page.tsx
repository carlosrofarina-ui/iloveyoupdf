import { getTranslations, setRequestLocale } from "next-intl/server";
import { ToolBrowser } from "@/components/ToolBrowser";
import { Featured } from "@/components/Featured";

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="pt-10 sm:pt-16 pb-6 max-w-3xl">
        <h1 className="font-display font-extrabold text-[2.6rem] leading-[1.02] sm:text-7xl tracking-tight text-balance">
          {t("headline")}
        </h1>
        <p className="mt-5 text-lg sm:text-xl leading-relaxed text-ink/80 dark:text-white/75 max-w-[60ch]">{t("sub")}</p>
      </section>
      <Featured />
      <ToolBrowser />
    </div>
  );
}
