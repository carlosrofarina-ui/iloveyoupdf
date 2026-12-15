import { getTranslations } from "next-intl/server";
import { ChevronDown } from "lucide-react";
import { Link } from "@/i18n/navigation";
import type { Tool } from "@/lib/tools";
import { FAQS, STEPS, related } from "@/lib/related";
import { TOOL_ICONS } from "./icons";

/** Indexable guide shown under the tool's work area: intro, how-to, benefits, FAQ and related links. */
export async function ToolSeo({ tool, maxMb }: { tool: Tool; maxMb: number }) {
  const t = await getTranslations();
  const name = t(`tools.${tool.id}.name`);
  return (
    <div className="mt-20 pb-6 border-t border-ink/10 dark:border-white/10 pt-12 text-ink/85 dark:text-white/80">
      <p className="text-lg leading-relaxed max-w-[70ch]">{t(`tools.${tool.id}.desc`)} {t("seo.introMore")}</p>

      <section aria-labelledby="how-h" className="mt-12">
        <h2 id="how-h" className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-ink dark:text-white">{t("seo.howTitle", { name })}</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
          {STEPS.map((i) => (
            <li key={i} id={`how-${i}`} className="glass rounded-[20px] p-5">
              <span className="grid size-9 place-items-center rounded-full hero-wash text-white font-bold" aria-hidden>{i}</span>
              <h3 className="mt-3 font-semibold text-lg text-ink dark:text-white">{t(`seo.step${i}Name`)}</h3>
              <p className="mt-1">{t(`seo.step${i}Text`, { name })}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="why-h" className="mt-12">
        <h2 id="why-h" className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-ink dark:text-white">{t("seo.benefitsTitle")}</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-3">
          {STEPS.map((i) => (
            <li key={i}>
              <h3 className="font-semibold text-lg text-ink dark:text-white">{t(`seo.b${i}Title`)}</h3>
              <p className="mt-1">{t(`seo.b${i}Text`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="tfaq-h" className="mt-12">
        <h2 id="tfaq-h" className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-ink dark:text-white">{t("seo.faqTitle", { name })}</h2>
        <div className="mt-6 flex flex-col gap-3">
          {FAQS.map((i) => (
            <details key={i} className="faq glass rounded-[20px] px-5 py-4">
              <summary className="flex items-center justify-between gap-4 cursor-pointer font-semibold text-lg text-ink dark:text-white">
                {t(`seo.q${i}`, { name })} <ChevronDown className="faq-chev size-5 shrink-0" aria-hidden />
              </summary>
              <p className="mt-3">{t(`seo.a${i}`, { name, mb: maxMb })}</p>
            </details>
          ))}
        </div>
      </section>

      <nav aria-labelledby="rel-h" className="mt-12">
        <h2 id="rel-h" className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-ink dark:text-white">{t("seo.relatedTitle")}</h2>
        <ul className="mt-6 grid gap-3 grid-cols-2 sm:grid-cols-3">
          {related(tool).map((r) => {
            const Icon = TOOL_ICONS[r.id];
            return (
              <li key={r.id}>
                <Link href={`/${r.id}`} className="glass flex items-center gap-3 rounded-2xl px-4 py-3 font-semibold text-ink dark:text-white hover:text-heart-deep dark:hover:text-coral">
                  <Icon className="size-5 shrink-0" aria-hidden /> {t(`tools.${r.id}.name`)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
