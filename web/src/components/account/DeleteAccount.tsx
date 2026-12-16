"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShieldAlert } from "lucide-react";
import { signOut } from "next-auth/react";
import { input, useMe } from "./useMe";

/** "Excluir minha conta": a quiet danger zone at the end of "Meus arquivos" (LGPD: right to erasure). */
export function DeleteAccount() {
  const t = useTranslations("erase");
  const me = useMe();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me?.user) return null;
  const withPassword = me.user.hasPassword !== false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await fetch("/api/account/me", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(withPassword ? { password: value } : { confirm: value }),
    }).catch(() => null);
    if (r?.status === 204) {
      await signOut({ redirect: false });
      window.location.assign(`/${locale}?account=deleted`);
      return;
    }
    const code = (await r?.json().catch(() => null))?.error as string | undefined;
    setError(t(code === "wrong_password" || code === "confirm_mismatch" || code === "rate_limited" ? `errors.${code}` : "errors.failed"));
    setBusy(false);
  };

  return (
    <section aria-labelledby="erase-title" className="mt-16 rounded-3xl border-2 border-heart/25 bg-blush/40 dark:bg-heart/5 dark:border-heart/30 p-6 sm:p-8" data-testid="delete-account">
      <div className="flex items-start gap-4">
        <span className="grid place-items-center size-11 shrink-0 rounded-2xl bg-gradient-to-br from-coral to-heart text-white"><ShieldAlert className="size-6" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h2 id="erase-title" className="font-display text-2xl font-extrabold tracking-tight">{t("title")}</h2>
          <p className="mt-1 text-ink/80 dark:text-white/75 max-w-2xl">{t("lead")}</p>
          {!open ? (
            <button type="button" onClick={() => setOpen(true)} className="mt-4 rounded-full border-2 border-heart px-5 py-2 font-semibold text-heart-deep dark:text-coral hover:bg-heart hover:text-white transition-colors">
              {t("start")}
            </button>
          ) : (
            <form onSubmit={submit} className="mt-4 max-w-md">
              <label className="block text-sm font-semibold">
                {withPassword ? t("password") : t("confirm", { email: me.user.email ?? "" })}
                <input className={input} type={withPassword ? "password" : "email"} autoComplete={withPassword ? "current-password" : "off"}
                  required value={value} onChange={(e) => setValue(e.target.value)} data-testid="delete-account-input" />
              </label>
              {error && <p role="alert" className="mt-2 text-sm font-semibold text-heart-deep dark:text-coral">{error}</p>}
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="submit" disabled={busy || !value} className="rounded-full bg-gradient-to-r from-coral to-heart px-5 py-2 font-semibold text-white disabled:opacity-50" data-testid="delete-account-submit">
                  {busy ? t("deleting") : t("submit")}
                </button>
                <button type="button" onClick={() => { setOpen(false); setValue(""); setError(null); }} className="rounded-full px-5 py-2 font-semibold hover:bg-ink/5 dark:hover:bg-white/10">{t("cancel")}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
