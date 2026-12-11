"use client";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

const NAMES: Record<Locale, string> = { "pt-BR": "Português", es: "Español", en: "English" };

export function LocaleSwitcher() {
  const t = useTranslations("nav");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  return (
    <label className="relative">
      <span className="sr-only">{t("language")}</span>
      <select value={locale} onChange={(e) => router.replace(pathname, { locale: e.target.value as Locale })}
        className="h-10 rounded-full border border-ink/15 dark:border-white/20 bg-transparent px-3 text-sm font-medium dark:bg-night">
        {routing.locales.map((l) => <option key={l} value={l}>{NAMES[l]}</option>)}
      </select>
    </label>
  );
}
