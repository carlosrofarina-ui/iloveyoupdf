import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

export async function Footer() {
  const t = await getTranslations();
  return (
    <footer className="mt-24 border-t border-ink/10 dark:border-white/10">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 flex flex-col sm:flex-row gap-4 sm:items-center text-sm text-ink/75 dark:text-white/70">
        <p>{t("footer.made")}</p>
        <nav aria-label="Footer" className="sm:ms-auto flex gap-5">
          <Link href="/about" className="hover:underline">{t("nav.about")}</Link>
          <Link href="/privacy" className="hover:underline">{t("nav.privacy")}</Link>
          <Link href="/terms" className="hover:underline">{t("nav.terms")}</Link>
        </nav>
      </div>
    </footer>
  );
}
