"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Check, Copy, Download, FileUp, Loader2, Plus, Trash2 } from "lucide-react";
import { loadPdfjs } from "@/lib/sign/browser";
import { FieldPage, type Field } from "./FieldPage";
import { input, primary, secondary, useMe } from "./useMe";

interface Req { id: string; token: string; fileName: string; status: "pending" | "signed" | "expired"; createdAt: string; expiresAt: string; signedAt: string | null; signerName: string | null }

const linkFor = (token: string, locale: string) => `${window.location.origin}/${locale}/s/${token}`;

function CopyLink({ url }: { url: string }) {
  const t = useTranslations("signreq");
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <input readOnly value={url} className={`${input} !mt-0 h-10 text-sm flex-1 min-w-[14rem]`} aria-label={t("copy")} onFocus={(e) => e.currentTarget.select()} data-testid="sign-link" />
      <button type="button" className={`${secondary} !py-2 text-sm`} onClick={async () => { await navigator.clipboard?.writeText(url).catch(() => {}); setDone(true); setTimeout(() => setDone(false), 2000); }}>
        {done ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}{done ? t("copied") : t("copy")}
      </button>
    </div>
  );
}

export function SignRequests() {
  const t = useTranslations("signreq");
  const fmt = useFormatter();
  const locale = useLocale();
  const [list, setList] = useState<Req[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(0);
  const [fields, setFields] = useState<Field[]>([]);
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [signerEmail, setSignerEmail] = useState("");
  const [emailed, setEmailed] = useState<string | null>(null);
  const me = useMe();
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/sign-requests", { cache: "no-store" });
    if (r.ok) setList((await r.json()).requests);
  }, []);
  useEffect(() => { load(); }, [load]);

  const open = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setCreated(null); setEmailed(null); setFields([]); setPage(0);
    const m = await loadPdfjs();
    try {
      setDoc(await m.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise);
      setFile(f);
    } catch {
      setError(t("choose"));
    }
  };

  const create = async () => {
    if (!file) return;
    if (!fields.length) return setError(t("needField"));
    setBusy(true); setError(null);
    const form = new FormData();
    form.append("file", file, file.name);
    form.append("fields", JSON.stringify(fields));
    form.append("days", days);
    form.append("locale", locale);
    if (signerEmail.trim()) form.append("signerEmail", signerEmail.trim());
    const r = await fetch("/api/sign-requests", { method: "POST", body: form });
    setBusy(false);
    if (!r.ok) {
      const code = ((await r.json().catch(() => ({}))) as { error?: string }).error;
      return setError(code === "invalid_email" ? t("invalidEmail") : t("needField"));
    }
    const { request, emailed: sent } = (await r.json()) as { request: Req & { signerEmail?: string }; emailed?: string };
    setCreated(linkFor(request.token, locale));
    setEmailed(sent === "sent" ? t("emailed", { email: signerEmail.trim() }) : sent && sent !== "none" ? t("emailFailed") : null);
    setSignerEmail("");
    setDoc(null); setFile(null); setFields([]);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/sign-requests/${id}`, { method: "DELETE" });
    load();
  };

  const when = (s: string) => fmt.dateTime(new Date(s), { dateStyle: "medium", timeStyle: "short" });
  const badge = { pending: "bg-amber-400/20 text-amber-800 dark:text-amber-200", signed: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", expired: "bg-ink/10 text-ink/70 dark:bg-white/10 dark:text-white/70" };

  return (
    <div className="mt-8 grid gap-10">
      <section aria-labelledby="new-h" className="glass rounded-[28px] p-6 sm:p-8">
        <h2 id="new-h" className="font-display text-2xl font-bold">{t("new")}</h2>
        <input ref={picker} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden data-testid="sign-file" onChange={(e) => open(e.target.files?.[0])} />
        {!doc && (
          <button type="button" className={`${primary} mt-4`} onClick={() => picker.current?.click()}><FileUp className="size-5" aria-hidden />{t("choose")}</button>
        )}
        {created && (
          <div className="mt-6" role="status">
            {emailed && <p className="font-semibold mb-2" data-testid="sign-emailed">{emailed}</p>}
            <p className="font-semibold mb-2">{t("linkReady")}</p>
            <CopyLink url={created} />
          </div>
        )}
        {doc && (
          <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_18rem] items-start">
            <div>
              <p className="mb-3 text-sm text-ink/75 dark:text-white/70">{t("place")}</p>
              <FieldPage doc={doc} page={page} setPage={setPage} fields={fields} onChange={setFields} />
            </div>
            <div className="grid gap-4 lg:sticky lg:top-24">
              <p className="font-semibold truncate">{file?.name}</p>
              <button type="button" className={secondary} onClick={() => setFields((f) => [...f, { page, x: 0.55, y: 0.82, w: 0.3, h: 0.07 }])}>
                <Plus className="size-4" aria-hidden />{t("addField")}
              </button>
              <label className="font-medium">{t("days")}
                <select value={days} onChange={(e) => setDays(e.target.value)} className={input}>
                  {["1", "3", "7", "14", "30"].map((d) => <option key={d} value={d}>{t("daysN", { n: Number(d) })}</option>)}
                </select>
              </label>
              {me?.mail && (
                <label className="font-medium">{t("signerEmail")}
                  <input type="email" name="signerEmail" value={signerEmail} onChange={(e) => setSignerEmail(e.target.value)} autoComplete="off" maxLength={254} className={input} aria-describedby="signer-email-hint" />
                  <span id="signer-email-hint" className="block mt-1 text-sm font-normal text-ink/65 dark:text-white/60">{t("signerEmailHint")}</span>
                </label>
              )}
              {error && <p role="alert" className="text-sm font-medium text-heart-deep dark:text-coral">{error}</p>}
              <button type="button" className={primary} disabled={busy} onClick={create}>
                {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}{busy ? t("creating") : t("create")}
              </button>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="list-h">
        <h2 id="list-h" className="font-display text-2xl font-bold">{t("list")}</h2>
        {list && !list.length && <p className="mt-4 text-ink/70 dark:text-white/65">{t("none")}</p>}
        <ul className="mt-4 grid gap-3" data-testid="sign-requests">
          {list?.map((r) => (
            <li key={r.id} className="glass rounded-2xl p-4 sm:p-5 grid gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-semibold flex-1 min-w-0 truncate">{r.fileName}</p>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${badge[r.status]}`} data-testid="sign-status">{t(`status.${r.status}`)}</span>
              </div>
              <p className="text-sm text-ink/70 dark:text-white/65">
                {r.status === "signed" && r.signedAt ? t("signedBy", { name: r.signerName ?? "", date: when(r.signedAt) }) : t("expires", { date: when(r.expiresAt) })}
              </p>
              {r.status === "pending" && <CopyLink url={linkFor(r.token, locale)} />}
              <div className="flex flex-wrap gap-2">
                {r.status === "signed" && (
                  <a href={`/api/sign-requests/${r.id}?download=signed`} className={`${primary} !py-2 text-sm`}><Download className="size-4" aria-hidden />{t("downloadSigned")}</a>
                )}
                <button type="button" onClick={() => remove(r.id)} className={`${secondary} !py-2 text-sm`}><Trash2 className="size-4" aria-hidden />{t("delete")}</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
