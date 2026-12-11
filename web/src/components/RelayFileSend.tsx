"use client";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, FileUp, Loader2 } from "lucide-react";

/** Phone side: send a PDF or photo already on the phone, without scanning. */
export function RelayFileSend({ code }: { code: string }) {
  const t = useTranslations("relay");
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [count, setCount] = useState(0);

  const send = async (files: FileList) => {
    setState("sending");
    try {
      for (const f of Array.from(files)) {
        const form = new FormData();
        form.append("file", f, f.name);
        const r = await fetch(`/api/relay/${code}`, { method: "POST", body: form });
        if (!r.ok) throw new Error(String(r.status));
        setCount((c) => c + 1);
      }
      setState("sent");
    } catch {
      setState("error");
    }
  };

  return (
    <section className="mb-16 -mt-6 rounded-[24px] border-2 border-ink/10 dark:border-white/15 px-6 py-5 flex flex-wrap items-center gap-4">
      <p className="flex-1 min-w-[12rem] font-medium">{t("fileInstead")}</p>
      <button type="button" onClick={() => input.current?.click()} disabled={state === "sending"}
        className="inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-5 py-3 font-semibold hover:border-heart">
        {state === "sending" ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <FileUp className="size-5" aria-hidden />} {t("pickFile")}
      </button>
      <input ref={input} type="file" accept="application/pdf,image/*" multiple className="sr-only" tabIndex={-1} aria-hidden data-testid="relay-file-input"
        onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ""; }} />
      {state === "sent" && <p aria-live="polite" className="w-full inline-flex items-center gap-2 font-semibold"><Check className="size-5 text-heart" aria-hidden />{t("sentCount", { count })}</p>}
      {state === "error" && <p role="alert" className="w-full font-medium text-heart-deep dark:text-coral">{t("sendError")}</p>}
    </section>
  );
}
