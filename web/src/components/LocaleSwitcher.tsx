"use client";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Globe, Search } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { LOCALES, LOCALE_CODES, type LocaleCode } from "@/i18n/locales";

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Language picker: a button that opens a searchable list (endonym, English name and code all match). */
export function LocaleSwitcher() {
  const t = useTranslations("nav");
  const locale = useLocale() as LocaleCode;
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();

  const list = useMemo(() => {
    const f = fold(q.trim());
    return LOCALE_CODES.filter((c) => !f || fold(`${LOCALES[c].name} ${LOCALES[c].en} ${c}`).includes(f));
  }, [q]);

  useEffect(() => {
    if (!open) return;
    setQ(""); setActive(Math.max(0, LOCALE_CODES.indexOf(locale)));
    requestAnimationFrame(() => search.current?.focus());
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, locale]);

  useEffect(() => {
    document.getElementById(`${listId}-${list[active]}`)?.scrollIntoView({ block: "nearest" });
  }, [active, list, listId]);

  const pick = (l: LocaleCode) => { setOpen(false); if (l !== locale) router.replace(pathname, { locale: l }); };

  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") { setOpen(false); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, list.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === "Enter" && list[active]) { e.preventDefault(); pick(list[active]); }
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${t("language")}: ${LOCALES[locale].name}`} data-testid="locale-button"
        className="h-10 inline-flex items-center gap-1.5 sm:gap-2 rounded-full border border-ink/15 dark:border-white/20 px-2.5 sm:px-3 text-sm font-medium hover:border-heart">
        <Globe className="size-4 shrink-0" aria-hidden />
        {/* phones: the short code only, so the header fits 360–390 px with "Entrar" + theme */}
        <span className="sm:hidden uppercase text-xs font-semibold">{locale.split("-")[0]}</span>
        <span className="hidden sm:inline max-w-[6.5rem] truncate">{LOCALES[locale].name}</span>
      </button>
      {open && (
        <div role="dialog" aria-label={t("language")} onKeyDown={keys}
          className="absolute end-0 top-12 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-ink/10 dark:border-white/15 bg-paper dark:bg-night shadow-[0_20px_50px_-15px_rgba(27,37,57,0.45)] p-2 reveal-in">
          <label className="relative block">
            <span className="sr-only">{t("languageSearch")}</span>
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-4 text-ink/50 dark:text-white/50" aria-hidden />
            <input ref={search} type="search" value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} placeholder={t("languageSearch")}
              role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={list[active] ? `${listId}-${list[active]}` : undefined}
              className="w-full h-10 rounded-xl border-2 border-ink/10 dark:border-white/15 bg-transparent ps-9 pe-3 text-sm outline-none focus:border-heart" />
          </label>
          <ul id={listId} role="listbox" aria-label={t("language")} className="mt-2 max-h-72 overflow-y-auto overscroll-contain">
            {list.map((c, i) => (
              <li key={c} id={`${listId}-${c}`} role="option" aria-selected={c === locale} lang={c}
                onClick={() => pick(c)} onPointerMove={() => setActive(i)}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm cursor-pointer ${i === active ? "bg-blush dark:bg-night-2" : ""}`}>
                <span className="flex-1 truncate font-medium" dir="auto">{LOCALES[c].name}</span>
                <span className="text-xs text-ink/55 dark:text-white/50" dir="ltr">{c}</span>
                {c === locale && <Check className="size-4 text-heart" aria-hidden />}
              </li>
            ))}
            {!list.length && <li className="px-3 py-3 text-sm text-ink/60 dark:text-white/55">{t("noLanguage")}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
