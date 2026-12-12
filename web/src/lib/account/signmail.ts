import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowMail, sendMail, smtpEnabled } from "@/lib/mail/mailer";
import { ATTACHED, mailLang, renderMail, siteUrl } from "@/lib/mail/templates";
import { signedPdf } from "./signreq";

type Req = typeof schema.signRequests.$inferSelect;
/** Signed PDFs up to this size go attached; bigger ones are a link to the dashboard. */
export const ATTACH_MAX_BYTES = 8 * 1024 * 1024;

const ownerOf = async (id: string) => (await db().select().from(schema.users).where(eq(schema.users.id, id)).limit(1))[0] ?? null;

/** E-mails the signing link to `signerEmail` (rate limited per owner, IP and recipient). */
export async function emailSignRequest(r: Req, opts: { origin?: string; ip?: string }): Promise<"sent" | "off" | "rate_limited" | "failed" | "none"> {
  if (!r.signerEmail) return "none";
  if (!smtpEnabled()) return "off";
  if (!allowMail({ user: r.ownerId, ip: opts.ip, to: r.signerEmail })) return "rate_limited";
  const owner = await ownerOf(r.ownerId);
  const locale = r.locale ?? "en";
  const expires = new Intl.DateTimeFormat(mailLang(locale), { dateStyle: "long" }).format(r.expiresAt);
  const m = renderMail("signRequest", locale, {
    url: `${siteUrl(opts.origin)}/${locale}/s/${r.token}`,
    owner: owner?.name || owner?.email || "iloveyoupdf",
    file: r.fileName,
    expires,
    origin: opts.origin ?? "",
  });
  return (await sendMail({ to: r.signerEmail, ...m })) ? "sent" : "failed";
}

/** Tells the owner their document was signed, with the final PDF attached when small enough. */
export async function notifyOwnerSigned(requestId: string, opts: { origin?: string }): Promise<boolean> {
  if (!smtpEnabled()) return false;
  const [r] = await db().select().from(schema.signRequests).where(eq(schema.signRequests.id, requestId));
  if (!r || r.status !== "signed") return false;
  const owner = await ownerOf(r.ownerId);
  if (!owner) return false;
  const locale = r.locale ?? "en";
  const pdf = await signedPdf(r.id).catch(() => null);
  const attach = pdf && pdf.length <= ATTACH_MAX_BYTES;
  const m = renderMail("signed", locale, {
    url: `${siteUrl(opts.origin)}/${locale}/sign-requests`,
    signer: r.signerName ?? "",
    file: r.fileName,
    attached: ATTACHED[mailLang(locale)][attach ? "yes" : "no"],
    origin: opts.origin ?? "",
  });
  const name = r.fileName.replace(/\.pdf$/i, "") + `-${{ "pt-BR": "assinado", es: "firmado", en: "signed" }[mailLang(locale)]}.pdf`;
  return sendMail({ to: owner.email, ...m, attachments: attach ? [{ filename: name, content: pdf, contentType: "application/pdf" }] : undefined });
}
