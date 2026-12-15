import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MonitorSmartphone } from "lucide-react";
import { LivePhone } from "@/components/LivePhone";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "live" });
  return { title: t("phone.title"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** Opened on the phone from the computer's live-scan QR; the secret stays in the URL fragment. */
export default async function LivePage({ params }: { params: Promise<{ locale: string; code: string }> }) {
  const { locale, code } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("live");
  return (
    <div className="mx-auto max-w-xl px-4 sm:px-6 pt-8">
      <div className="flex items-start gap-4 reveal-in">
        <span className="size-14 shrink-0 grid place-items-center rounded-2xl hero-wash text-white drop-glow">
          <MonitorSmartphone className="size-7" aria-hidden />
        </span>
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">{t("phone.title")}</h1>
          <p className="mt-2 text-ink/80 dark:text-white/75">{t("phone.desc")}</p>
        </div>
      </div>
      <LivePhone code={/^[a-z2-9]{10}$/.test(code) ? code : "invalid"} />
    </div>
  );
}
