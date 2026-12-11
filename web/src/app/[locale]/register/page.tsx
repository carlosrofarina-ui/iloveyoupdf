import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { accountsEnabled } from "@/lib/db";
import { AuthForm } from "@/components/account/AuthForm";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: "account" });
  return { title: t("registerTitle"), robots: { index: false } };
}

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!accountsEnabled()) notFound();
  const t = await getTranslations("account");
  const n = (await searchParams).next;
  const next = n && n.startsWith("/") && !n.startsWith("//") ? n : `/${locale}/files`;
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 pt-12 pb-20">
      <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">{t("registerTitle")}</h1>
      <AuthForm mode="register" next={next} />
    </div>
  );
}
