import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { ThemeToggle } from "./ThemeToggle";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { AccountMenu } from "./account/AccountMenu";

export async function Header() {
  const t = await getTranslations("nav");
  return (
    <header className="sticky top-0 z-40 border-b border-ink/10 dark:border-white/10 bg-paper/70 dark:bg-night/70 backdrop-blur-xl">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center gap-2 sm:gap-4">
        <Link href="/" aria-label={t("home")} className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-light.webp" alt="iloveyoupdf" width={160} height={32} className="h-7 sm:h-8 w-auto dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-dark.webp" alt="iloveyoupdf" width={160} height={32} className="h-7 sm:h-8 w-auto hidden dark:block" />
        </Link>
        <nav aria-label={t("tools")} className="ms-auto hidden md:flex gap-6 text-sm font-medium">
          <Link href="/#tools" className="hover:text-heart-deep dark:hover:text-coral">{t("tools")}</Link>
          <Link href="/about" className="hover:text-heart-deep dark:hover:text-coral">{t("about")}</Link>
        </nav>
        <div className="ms-auto md:ms-2 flex min-w-0 items-center gap-1.5 sm:gap-2">
          <AccountMenu />
          <LocaleSwitcher />
          <ThemeToggle label={t("theme")} />
        </div>
      </div>
    </header>
  );
}
