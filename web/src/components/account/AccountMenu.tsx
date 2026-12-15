"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CircleUserRound } from "lucide-react";
import { signOut } from "next-auth/react";
import { Link } from "@/i18n/navigation";
import { useMe } from "./useMe";

/** Header entry: nothing when accounts are off, "Sign in" when signed out, a small menu when signed in. */
export function AccountMenu() {
  const t = useTranslations("account");
  const me = useMe();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  if (!me?.enabled) return null;
  if (!me.user)
    return <Link href="/login" className="text-sm font-semibold rounded-full px-3 py-1.5 hover:text-heart-deep dark:hover:text-coral">{t("signIn")}</Link>;

  const item = "block px-4 py-2.5 text-sm hover:bg-heart/10 rounded-xl";
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-haspopup="menu" aria-label={t("menu")} onClick={() => setOpen((o) => !o)}
        className="size-10 grid place-items-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10" data-testid="account-menu">
        <CircleUserRound className="size-6" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute end-0 mt-2 w-64 glass rounded-2xl p-2 shadow-xl">
          <p className="px-4 py-2 text-xs text-ink/65 dark:text-white/60 truncate">{me.user.email}</p>
          <Link role="menuitem" href="/files" className={item} onClick={() => setOpen(false)}>{t("myFiles")}</Link>
          <Link role="menuitem" href="/history" className={item} onClick={() => setOpen(false)}>{t("history")}</Link>
          <Link role="menuitem" href="/sign-requests" className={item} onClick={() => setOpen(false)}>{t("signRequests")}</Link>
          <button role="menuitem" type="button" className={`${item} w-full text-start`} onClick={async () => { await signOut({ redirect: false }); window.location.assign(`/${locale}`); }}>{t("signOut")}</button>
        </div>
      )}
    </div>
  );
}
