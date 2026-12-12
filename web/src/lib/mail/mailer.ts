import nodemailer, { type Transporter } from "nodemailer";
import type { Attachment } from "nodemailer/lib/mailer";
import { RateLimiter } from "@/lib/account/security";

type Env = Record<string, string | undefined>;

/** E-mail is on only when SMTP_HOST and SMTP_FROM are set (any SMTP: Brevo, Resend, Gmail…). */
export const smtpEnabled = (env: Env = process.env) => Boolean(env.SMTP_HOST && env.SMTP_FROM);

const g = globalThis as unknown as { __ilypMail?: Transporter; __ilypMailTest?: Transporter | null };

/** Tests swap the transport (e.g. nodemailer's jsonTransport) instead of talking to a server. */
export function setTransportForTests(t: Transporter | null) {
  g.__ilypMailTest = t;
}

function transport(): Transporter {
  if (g.__ilypMailTest) return g.__ilypMailTest;
  if (!g.__ilypMail) {
    const port = Number(process.env.SMTP_PORT || 587);
    g.__ilypMail = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      // 465 = TLS from the start; 587/25/2525 = STARTTLS when the server offers it
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  }
  return g.__ilypMail;
}

export interface Mail { to: string; subject: string; html: string; text: string; attachments?: Attachment[] }

/** Sends one message; false (logged, never thrown) when SMTP is off or the server refuses. */
export async function sendMail(m: Mail): Promise<boolean> {
  if (!smtpEnabled() && !g.__ilypMailTest) return false;
  try {
    await transport().sendMail({ from: process.env.SMTP_FROM, to: m.to, subject: m.subject, html: m.html, text: m.text, attachments: m.attachments });
    return true;
  } catch (e) {
    console.error("[mail] send failed:", (e as Error).message);
    return false;
  }
}

/** E-mails per signed-in user, per IP and per recipient: keeps the site from being used to spam. */
export const mailLimits = {
  user: new RateLimiter(Number(process.env.MAIL_MAX_PER_USER_HOUR ?? 10), 60 * 60_000),
  ip: new RateLimiter(Number(process.env.MAIL_MAX_PER_IP_HOUR ?? 20), 60 * 60_000),
  to: new RateLimiter(5, 60 * 60_000),
};

/** Counts one e-mail against every given key; false when any is over its limit. */
export function allowMail(keys: { user?: string | null; ip?: string; to?: string }): boolean {
  const checks: [RateLimiter, string | null | undefined][] = [[mailLimits.user, keys.user], [mailLimits.ip, keys.ip], [mailLimits.to, keys.to?.toLowerCase()]];
  // evaluate all, so a blocked recipient still costs the sender
  return checks.map(([l, k]) => (k ? l.hit(k) : true)).every(Boolean);
}
