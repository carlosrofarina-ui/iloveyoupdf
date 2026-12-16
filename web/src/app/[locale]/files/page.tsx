import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireUser } from "@/components/account/guard";
import { FilesBrowser } from "@/components/account/FilesBrowser";
import { VerifyBanner } from "@/components/account/MailForms";
import { DeleteAccount } from "@/components/account/DeleteAccount";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: "history" });
  return { title: t("title"), robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(locale, "/files");
  const t = await getTranslations("history");
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-20">
      <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">{t("title")}</h1>
      <p className="mt-2 text-lg text-ink/80 dark:text-white/75 max-w-2xl">{t("lead")}</p>
      <VerifyBanner />
      <FilesBrowser />
      <DeleteAccount />
    </div>
  );
}
