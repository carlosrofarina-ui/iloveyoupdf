import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { accountsEnabled } from "@/lib/db";
import { PublicSigner } from "@/components/account/PublicSigner";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Public signing page: anyone with the link can sign, no account. */
export default async function Page({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  if (!accountsEnabled()) notFound();
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-20">
      <PublicSigner token={token} />
    </div>
  );
}
