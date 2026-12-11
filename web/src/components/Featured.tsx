import { getTranslations } from "next-intl/server";
import { ArrowRight, ScanLine } from "lucide-react";
import { Link } from "@/i18n/navigation";

/** Home highlight for the scanner. */
export async function Featured() {
  const t = await getTranslations("home");
  return (
    <Link href="/scan-to-pdf"
      className="group mb-6 flex flex-col sm:flex-row sm:items-center gap-5 rounded-[28px] border-2 border-ink/10 dark:border-white/15 bg-blush/50 dark:bg-night-2 px-6 py-6 sm:px-8 hover:border-heart transition-colors">
      <span className="relative size-16 shrink-0 grid place-items-center rounded-2xl bg-ink text-white dark:bg-white dark:text-ink">
        <ScanLine className="size-8" aria-hidden />
        <span className="absolute -top-2 -right-3 rounded-full hero-wash text-white text-xs font-bold uppercase tracking-wider px-2 py-0.5">{t("featuredTag")}</span>
      </span>
      <span className="flex-1">
        <span className="block font-display text-2xl font-bold tracking-tight">{t("featuredTitle")}</span>
        <span className="block mt-1 text-ink/75 dark:text-white/70">{t("featuredText")}</span>
      </span>
      <span className="self-start sm:self-auto inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-3 font-semibold">
        {t("featuredCta")} <ArrowRight className="size-4 group-hover:translate-x-0.5 transition-transform" aria-hidden />
      </span>
    </Link>
  );
}
