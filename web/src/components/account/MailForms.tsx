"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2, Loader2, MailCheck, MailWarning } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { input, loadMe, primary, useMe } from "./useMe";

const json = { "content-type": "application/json" };
const alertCls = "rounded-xl bg-heart/10 text-heart-deep dark:text-coral px-4 py-3 text-sm font-medium";
const okCls = "rounded-xl bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 px-4 py-3 text-sm font-medium flex gap-2 items-start";

/** "Esqueci minha senha": the answer never reveals whether the e-mail has an account. */
export function ForgotForm() {
  const t = useTranslations("account");
  const locale = useLocale();
  const [state, setState] = useState<"idle" | "busy" | "sent" | "rate_limited" | "generic">("idle");

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setState("busy");
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    try {
      const r = await fetch("/api/account/forgot", { method: "POST", headers: json, body: JSON.stringify({ email, locale }) });
      setState(r.ok ? "sent" : r.status === 429 ? "rate_limited" : "generic");
    } catch {
      setState("generic");
    }
  };

  return (
    <form onSubmit={submit} className="glass rounded-[28px] p-6 sm:p-8 grid gap-4 max-w-md" noValidate>
      <p className="text-ink/80 dark:text-white/75">{t("forgotLead")}</p>
      <label className="font-medium">{t("email")}
        <input name="email" type="email" required autoComplete="email" className={input} />
      </label>
      {state === "sent" && <p role="status" className={okCls}><MailCheck className="size-5 shrink-0" aria-hidden />{t("forgotSent")}</p>}
      {(state === "rate_limited" || state === "generic") && <p role="alert" className={alertCls}>{t(`errors.${state}`)}</p>}
      <button type="submit" disabled={state === "busy"} className={primary}>
        {state === "busy" && <Loader2 className="size-5 animate-spin" aria-hidden />}{t("forgotSubmit")}
      </button>
      <Link href="/login" className="text-sm font-semibold underline underline-offset-4">{t("backToLogin")}</Link>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const t = useTranslations("account");
  const [state, setState] = useState<"idle" | "busy" | "done" | "invalid_token" | "weak_password" | "rate_limited" | "generic">("idle");

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setState("busy");
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    try {
      const r = await fetch("/api/account/reset", { method: "POST", headers: json, body: JSON.stringify({ token, password }) });
      if (r.ok) return setState("done");
      const code = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "generic";
      setState(code === "invalid_token" || code === "weak_password" || code === "rate_limited" ? code : "generic");
    } catch {
      setState("generic");
    }
  };

  if (state === "done")
    return (
      <div className="glass rounded-[28px] p-6 sm:p-8 grid gap-4 max-w-md">
        <p role="status" className={okCls}><CheckCircle2 className="size-5 shrink-0" aria-hidden />{t("resetDone")}</p>
        <Link href="/login" className={primary}>{t("submitLogin")}</Link>
      </div>
    );
  return (
    <form onSubmit={submit} className="glass rounded-[28px] p-6 sm:p-8 grid gap-4 max-w-md" noValidate>
      <label className="font-medium">{t("newPassword")}
        <input name="password" type="password" required minLength={8} autoComplete="new-password" className={input} aria-describedby="pw-hint" />
        <span id="pw-hint" className="block mt-1 text-sm font-normal text-ink/65 dark:text-white/60">{t("passwordHint")}</span>
      </label>
      {state !== "idle" && state !== "busy" && (
        <p role="alert" className={alertCls}>
          {t(`errors.${state}`)}{" "}
          {state === "invalid_token" && <Link href="/forgot-password" className="underline underline-offset-4">{t("forgotLink")}</Link>}
        </p>
      )}
      <button type="submit" disabled={state === "busy"} className={primary}>
        {state === "busy" && <Loader2 className="size-5 animate-spin" aria-hidden />}{t("resetSubmit")}
      </button>
    </form>
  );
}

/** Landing page of the confirmation link: confirms with a POST (link scanners only GET). */
export function VerifyEmail({ token }: { token: string }) {
  const t = useTranslations("account");
  const [state, setState] = useState<"busy" | "ok" | "bad">("busy");
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    fetch("/api/account/verify", { method: "POST", headers: json, body: JSON.stringify({ token }) })
      .then((r) => { setState(r.ok ? "ok" : "bad"); if (r.ok) loadMe(true); })
      .catch(() => setState("bad"));
  }, [token]);
  return (
    <div className="glass rounded-[28px] p-6 sm:p-8 grid gap-4 max-w-md" aria-live="polite">
      {state === "busy" && <p className="flex items-center gap-2"><Loader2 className="size-5 animate-spin" aria-hidden />{t("verifying")}</p>}
      {state === "ok" && <p role="status" className={okCls}><CheckCircle2 className="size-5 shrink-0" aria-hidden />{t("verified")}</p>}
      {state === "bad" && <p role="alert" className={alertCls}>{t("errors.invalid_token")}</p>}
      {state !== "busy" && <Link href="/files" className={primary}>{t("myFiles")}</Link>}
    </div>
  );
}

/** Reminder for signed-in users whose e-mail is not confirmed yet (only when SMTP is on). */
export function VerifyBanner() {
  const t = useTranslations("account");
  const locale = useLocale();
  const me = useMe();
  const [state, setState] = useState<"idle" | "busy" | "sent" | "rate_limited" | "mail_failed">("idle");
  if (!me?.mail || !me.user || me.user.verified) return null;

  const resend = async () => {
    setState("busy");
    const r = await fetch("/api/account/resend-verification", { method: "POST", headers: json, body: JSON.stringify({ locale }) }).catch(() => null);
    setState(r?.ok ? "sent" : r?.status === 429 ? "rate_limited" : "mail_failed");
  };

  return (
    <div role="status" data-testid="verify-banner" className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-heart/25 bg-blush/70 dark:bg-heart/10 px-4 py-3 text-sm">
      <MailWarning className="size-5 shrink-0 text-heart-deep dark:text-coral" aria-hidden />
      <p className="flex-1 min-w-[14rem]">{t("verifyBanner", { email: me.user.email ?? "" })}</p>
      {state === "sent" ? (
        <span className="font-semibold">{t("resent")}</span>
      ) : (
        <button type="button" onClick={resend} disabled={state === "busy"} className="rounded-full bg-white dark:bg-night px-4 py-1.5 font-semibold shadow-sm hover:text-heart-deep disabled:opacity-60">
          {state === "busy" && <Loader2 className="inline size-4 animate-spin me-1" aria-hidden />}{t("resend")}
        </button>
      )}
      {(state === "rate_limited" || state === "mail_failed") && <span className="w-full text-heart-deep dark:text-coral">{t(`errors.${state}`)}</span>}
    </div>
  );
}
