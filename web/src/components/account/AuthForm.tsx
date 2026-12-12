"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { input, loadMe, primary, secondary, useMe } from "./useMe";

export function AuthForm({ mode, next }: { mode: "login" | "register"; next: string }) {
  const t = useTranslations("account");
  const me = useMe();
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "");
    const password = String(f.get("password") ?? "");
    try {
      if (mode === "register") {
        const r = await fetch("/api/account/register", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: f.get("name"), email, password, locale }),
        });
        if (!r.ok) {
          const code = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "generic";
          setError(["invalid_email", "weak_password", "email_taken", "rate_limited"].includes(code) ? code : "generic");
          return;
        }
      }
      const res = await signIn("credentials", { email, password, redirect: false });
      if (!res || res.error) return setError("invalid");
      await loadMe(true);
      window.location.assign(next);
    } catch {
      setError("generic");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-8 grid gap-8 md:grid-cols-[1fr_minmax(0,26rem)] items-start">
      <p className="text-lg text-ink/80 dark:text-white/75 max-w-md">{t("loginLead")}</p>
      <form onSubmit={submit} className="glass rounded-[28px] p-6 sm:p-8 grid gap-4" noValidate>
        {mode === "register" && (
          <label className="font-medium">{t("name")}
            <input name="name" autoComplete="name" className={input} maxLength={100} />
          </label>
        )}
        <label className="font-medium">{t("email")}
          <input name="email" type="email" required autoComplete="email" className={input} />
        </label>
        <label className="font-medium">{t("password")}
          <input name="password" type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} className={input} aria-describedby="pw-hint" />
          {mode === "register" && <span id="pw-hint" className="block mt-1 text-sm font-normal text-ink/65 dark:text-white/60">{t("passwordHint")}</span>}
        </label>
        {error && <p role="alert" className="rounded-xl bg-heart/10 text-heart-deep dark:text-coral px-4 py-3 text-sm font-medium">{t(`errors.${error}`)}</p>}
        <button type="submit" disabled={busy} className={primary}>
          {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
          {mode === "login" ? t("submitLogin") : t("submitRegister")}
        </button>
        {me?.google && (
          <>
            <p className="text-center text-sm text-ink/60 dark:text-white/55">{t("or")}</p>
            <button type="button" className={secondary} onClick={() => signIn("google", { redirectTo: next })}>{t("google")}</button>
          </>
        )}
        <Link href={mode === "login" ? "/register" : "/login"} className="text-sm font-semibold underline underline-offset-4">
          {mode === "login" ? t("toRegister") : t("toLogin")}
        </Link>
        {mode === "login" && (me?.mail
          ? <Link href="/forgot-password" className="text-sm font-semibold text-heart-deep dark:text-coral underline underline-offset-4" data-testid="forgot-link">{t("forgotLink")}</Link>
          : <p className="text-xs text-ink/60 dark:text-white/55">{t("forgot")}</p>)}
      </form>
    </div>
  );
}
