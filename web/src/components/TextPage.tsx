import { getTranslations, setRequestLocale } from "next-intl/server";

export async function TextPage({ locale, page }: { locale: string; page: "about" | "privacy" | "terms" }) {
  setRequestLocale(locale);
  const t = await getTranslations(`pages.${page}`);
  const body = t.raw("body") as string[];
  return (
    <article className="mx-auto max-w-2xl px-4 sm:px-6 pt-12">
      <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">{t("title")}</h1>
      <div className="mt-8 flex flex-col gap-5 text-lg leading-relaxed">
        {body.map((p, i) => <p key={i}>{p}</p>)}
      </div>
    </article>
  );
}
