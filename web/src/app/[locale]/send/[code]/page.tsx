import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Smartphone, TimerOff } from "lucide-react";
import { ScanLoader } from "@/components/ScanLoader";
import { RelayFileSend } from "@/components/RelayFileSend";
import { getSession, isCode } from "@/lib/relay/store";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "relay" });
  return { title: t("phoneTitle"), robots: { index: false, follow: false } };
}

/** Opened on the phone from the desktop QR code. */
export default async function SendPage({ params }: { params: Promise<{ locale: string; code: string }> }) {
  const { locale, code } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("relay");
  const live = isCode(code) && getSession(code);
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-8">
      <div className="flex items-start gap-5 reveal-in">
        <span className="size-14 shrink-0 grid place-items-center rounded-2xl hero-wash text-white drop-glow">
          {live ? <Smartphone className="size-7" aria-hidden /> : <TimerOff className="size-7" aria-hidden />}
        </span>
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">{live ? t("phoneTitle") : t("phoneExpired")}</h1>
          <p className="mt-2 text-lg text-ink/80 dark:text-white/75">{live ? t("phoneDesc") : t("phoneExpiredDesc")}</p>
        </div>
      </div>
      {live && (
        <>
          <ScanLoader relay={code} />
          <RelayFileSend code={code} />
        </>
      )}
    </div>
  );
}
