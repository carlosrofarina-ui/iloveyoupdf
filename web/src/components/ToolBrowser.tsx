"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Search, Upload, X } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { GROUPS, TOOLS, accepts } from "@/lib/tools";
import { setHandoff } from "@/lib/handoff";
import { TOOL_ICONS } from "./icons";
import { useTilt } from "./fx";

function TiltLink(props: React.ComponentProps<typeof Link>) {
  const ref = useTilt<HTMLAnchorElement>();
  return <Link ref={ref} {...props} />;
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function ToolBrowser() {
  const t = useTranslations();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // ?q= prefills the search (target of the WebSite SearchAction in the home's JSON-LD)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q.slice(0, 100));
  }, []);

  const visible = useMemo(() => {
    const q = norm(query.trim());
    return TOOLS.filter((tool) => {
      if (file && !accepts(tool, file.name, file.type)) return false;
      if (!q) return true;
      return norm(`${t(`tools.${tool.id}.name`)} ${t(`tools.${tool.id}.desc`)} ${t(`groups.${tool.group}`)}`).includes(q);
    });
  }, [query, file, t]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setHandoff([f]);
  };

  return (
    <>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}
        className={`fold hero-wash drop-glow text-white rounded-[28px] px-6 py-10 sm:px-12 sm:py-14 flex flex-col sm:flex-row sm:items-center gap-6 transition-transform ${over ? "scale-[1.01]" : ""}`}
      >
        <Upload className="size-12 shrink-0" strokeWidth={1.6} aria-hidden />
        <div className="flex-1">
          {file ? (
            <p className="font-display text-2xl sm:text-3xl font-semibold" aria-live="polite">
              {t("home.matching", { count: visible.length, name: file.name })}
            </p>
          ) : (
            <p className="font-display text-2xl sm:text-3xl font-semibold text-balance">{t("home.drop")}</p>
          )}
        </div>
        {file ? (
          <button type="button" onClick={() => { setFile(null); setHandoff([]); }}
            className="self-start sm:self-auto inline-flex items-center gap-2 rounded-full bg-white text-ink px-5 py-3 font-semibold">
            <X className="size-4" aria-hidden /> {t("home.clear")}
          </button>
        ) : (
          <button type="button" onClick={() => input.current?.click()}
            className="self-start sm:self-auto rounded-full bg-white text-ink px-5 py-3 font-semibold hover:bg-blush">
            {t("home.dropButton")}
          </button>
        )}
        <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
      </div>

      <section id="tools" className="pt-14 scroll-mt-4" aria-labelledby="tools-h">
        <h2 id="tools-h" className="sr-only">{t("nav.tools")}</h2>
        <label className="relative block max-w-md">
          <span className="sr-only">{t("home.searchLabel")}</span>
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 size-5 text-ink/50 dark:text-white/50" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("home.searchPlaceholder")}
            className="glass w-full h-12 rounded-full border-2 border-ink/15 dark:border-white/20 bg-transparent ps-12 pe-4 text-base placeholder:text-ink/55 dark:placeholder:text-white/50 focus:border-heart outline-none" />
        </label>

        {visible.length === 0 && <p className="mt-10 text-lg" role="status">{t("home.noResults")}</p>}

        <div className="mt-10 grid gap-x-12 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {GROUPS.map((g) => {
            const items = visible.filter((tool) => tool.group === g);
            if (!items.length) return null;
            return (
              <div key={g}>
                <h3 className="font-display text-xl font-semibold pb-3 border-b-2 border-heart">{t(`groups.${g}`)}</h3>
                <ul className="mt-2">
                  {items.map((tool) => {
                    const Icon = TOOL_ICONS[tool.id];
                    return (
                      <li key={tool.id}>
                        <TiltLink href={`/${tool.id}`} onClick={() => { if (file) router.prefetch(`/${tool.id}`); }}
                          className="tilt tool-card group flex gap-4 py-3 -mx-3 px-3 rounded-2xl">
                          <span className="size-11 shrink-0 grid place-items-center rounded-xl bg-blush text-heart-deep dark:bg-night-2 dark:text-coral group-hover:bg-white dark:group-hover:bg-night">
                            <Icon className="size-5" aria-hidden />
                          </span>
                          <span>
                            <span className="block font-semibold">{t(`tools.${tool.id}.name`)}</span>
                            <span className="block text-sm text-ink/70 dark:text-white/65 leading-snug">{t(`tools.${tool.id}.desc`)}</span>
                          </span>
                        </TiltLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
