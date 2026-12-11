import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("notFound");
  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 pt-16">
      <p className="font-display font-extrabold text-8xl sm:text-9xl text-heart-deep dark:text-coral" aria-hidden>404</p>
      <h1 className="mt-4 font-display text-4xl font-extrabold">{t("title")}</h1>
      <p className="mt-3 text-lg">{t("body")}</p>
      <Link href="/" className="mt-8 inline-block rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold">{t("home")}</Link>
    </div>
  );
}
