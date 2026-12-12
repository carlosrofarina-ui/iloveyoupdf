import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { accountsEnabled } from "@/lib/db";
import { smtpEnabled } from "@/lib/mail/mailer";
import { ResetForm } from "@/components/account/MailForms";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: "account" });
  return { title: t("resetTitle"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ token?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!accountsEnabled() || !smtpEnabled()) notFound();
  const t = await getTranslations("account");
  const token = (await searchParams).token ?? "";
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 pt-12 pb-20">
      <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight mb-8">{t("resetTitle")}</h1>
      <ResetForm token={token} />
    </div>
  );
}
