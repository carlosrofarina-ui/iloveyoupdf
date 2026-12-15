import { routing } from "@/i18n/routing";
import { getTranslations } from "next-intl/server";
import { Download, ScanLine, ShieldCheck, Gift, LayoutGrid, Languages, ChevronDown } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { TOOLS } from "@/lib/tools";
import { latestApk } from "@/lib/release";
import { Reveal, Tilt } from "./fx";

export async function HowItWorks() {
  const t = await getTranslations("home.how");
  const steps = ["1", "2", "3"] as const;
  return (
    <section aria-labelledby="how-h" className="pt-24">
      <h2 id="how-h" className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight">{t("title")}</h2>
      <Reveal as="ol" className="mt-10 grid gap-5 sm:grid-cols-3 stagger">
        {steps.map((s) => (
          <li key={s} className="glass step rounded-[24px] p-6">
            <span className="step-n font-display text-5xl font-extrabold" aria-hidden>{s}</span>
            <h3 className="mt-3 font-display text-xl font-bold">{t(`s${s}t`)}</h3>
            <p className="mt-2 text-ink/75 dark:text-white/70">{t(`s${s}d`)}</p>
          </li>
        ))}
      </Reveal>
    </section>
  );
}

export async function Benefits() {
  const t = await getTranslations("home.benefits");
  const items = [
    { icon: ShieldCheck, k: "privacy", v: null },
    { icon: Gift, k: "free", v: null },
    { icon: LayoutGrid, k: "tools", v: TOOLS.length },
    { icon: Languages, k: "langs", v: routing.locales.length },
  ] as const;
  return (
    <section aria-labelledby="ben-h" className="pt-24">
      <h2 id="ben-h" className="sr-only">{t("title")}</h2>
      <Reveal className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 stagger">
        {items.map(({ icon: Icon, k, v }) => (
          <Tilt key={k} className="glass rounded-[24px] p-6">
            <Icon className="size-7 text-heart-deep dark:text-coral" aria-hidden />
            <p className="mt-4 font-display text-2xl font-extrabold">{v === null ? t(`${k}T`) : t(`${k}T`, { n: v })}</p>
            <p className="mt-1 text-ink/75 dark:text-white/70">{t(`${k}D`)}</p>
          </Tilt>
        ))}
      </Reveal>
    </section>
  );
}

export async function Showcase() {
  const t = await getTranslations("home.showcase");
  const apk = await latestApk();
  return (
    <section aria-labelledby="show-h" className="pt-24 grid gap-10 lg:grid-cols-[1.1fr_1fr] items-center">
      <div>
        <h2 id="show-h" className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight">{t("title")}</h2>
        <p className="mt-4 text-lg text-ink/80 dark:text-white/75 max-w-[55ch]">{t("text")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/scan-to-pdf" className="btn-glow inline-flex items-center gap-2 rounded-full hero-wash text-white px-6 py-3 font-semibold">
            <ScanLine className="size-5" aria-hidden /> {t("scan")}
          </Link>
          <a href={apk.url} className="btn-lift inline-flex items-center gap-2 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold">
            <Download className="size-5" aria-hidden /> {t("apk")}
          </a>
        </div>
        <p className="mt-3 text-sm text-ink/70 dark:text-white/65">{apk.tag ? t("apkNote", { tag: apk.tag }) : t("apkNoteGeneric")}</p>
      </div>
      <Reveal className="phone-wrap" >
        <div className="phone" aria-hidden>
          <div className="phone-screen">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand-symbol.webp" alt="" width={72} height={72} loading="lazy" className="rounded-2xl" />
            <div className="scan-doc"><i /><i /><i /><i /><span className="scan-line" /></div>
            <span className="phone-btn" />
          </div>
        </div>
      </Reveal>
    </section>
  );
}

export async function Faq() {
  const t = await getTranslations("home.faq");
  const qs = ["1", "2", "3", "4", "5"];
  return (
    <section aria-labelledby="faq-h" className="pt-24 pb-10 max-w-3xl">
      <h2 id="faq-h" className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight">{t("title")}</h2>
      <div className="mt-8 flex flex-col gap-3">
        {qs.map((q) => (
          <details key={q} className="faq glass rounded-[20px] px-5 py-4">
            <summary className="flex items-center justify-between gap-4 cursor-pointer font-semibold text-lg">
              {t(`q${q}`)} <ChevronDown className="faq-chev size-5 shrink-0" aria-hidden />
            </summary>
            <p className="mt-3 text-ink/80 dark:text-white/75">{t(`a${q}`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
