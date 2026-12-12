/** Branded transactional e-mails (HTML + plain text) in pt-BR, es and en; other locales use en. */
export type MailKind = "verify" | "reset" | "signRequest" | "signed";
export type MailLang = "pt-BR" | "es" | "en";

export const mailLang = (locale?: string | null): MailLang =>
  locale === "pt-BR" || locale?.startsWith("pt") ? "pt-BR" : locale?.startsWith("es") ? "es" : "en";

/** Public base URL for links in e-mails (AUTH_URL, else the request origin). */
export const siteUrl = (origin?: string) => (process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "").replace(/\/$/, "") || origin || "http://localhost:3000");

interface Copy { subject: string; title: string; intro: string; button: string; note: string }
type Vars = Record<string, string>;

const COPY: Record<MailLang, Record<MailKind, Copy> & { footer: string; fallback: string }> = {
  "pt-BR": {
    verify: { subject: "Confirme seu e-mail no iloveyoupdf", title: "Confirme seu e-mail", intro: "Olá{name}! Falta só um passo: confirme que este e-mail é seu para proteger sua conta e poder recuperar a senha.", button: "Confirmar e-mail", note: "O link vale por 24 horas. Se você não criou uma conta, ignore esta mensagem." },
    reset: { subject: "Redefinir sua senha do iloveyoupdf", title: "Redefinir senha", intro: "Recebemos um pedido para trocar a senha da sua conta. Clique no botão para escolher uma nova.", button: "Escolher nova senha", note: "O link vale por 1 hora e só pode ser usado uma vez. Se não foi você, ignore: sua senha continua a mesma." },
    signRequest: { subject: "{owner} pediu sua assinatura em \"{file}\"", title: "Pedido de assinatura", intro: "{owner} pediu que você assine o documento \"{file}\". É só abrir, digitar seu nome e desenhar a assinatura, sem criar conta.", button: "Abrir e assinar", note: "O link vale até {expires}. Se você não esperava este pedido, ignore a mensagem." },
    signed: { subject: "\"{file}\" foi assinado", title: "Documento assinado", intro: "{signer} assinou \"{file}\". {attached}", button: "Ver meus pedidos", note: "O PDF final inclui uma página de auditoria com data, IP e hashes SHA-256." },
    footer: "iloveyoupdf — ferramentas de PDF grátis, sem cadastro obrigatório.",
    fallback: "Se o botão não funcionar, copie e cole este endereço no navegador:",
  },
  es: {
    verify: { subject: "Confirma tu correo en iloveyoupdf", title: "Confirma tu correo", intro: "¡Hola{name}! Solo falta un paso: confirma que este correo es tuyo para proteger tu cuenta y poder recuperar la contraseña.", button: "Confirmar correo", note: "El enlace vale 24 horas. Si no creaste una cuenta, ignora este mensaje." },
    reset: { subject: "Restablece tu contraseña de iloveyoupdf", title: "Restablecer contraseña", intro: "Recibimos una solicitud para cambiar la contraseña de tu cuenta. Pulsa el botón para elegir una nueva.", button: "Elegir nueva contraseña", note: "El enlace vale 1 hora y solo se puede usar una vez. Si no fuiste tú, ignóralo: tu contraseña no cambia." },
    signRequest: { subject: "{owner} solicita tu firma en \"{file}\"", title: "Solicitud de firma", intro: "{owner} te pide que firmes el documento \"{file}\". Ábrelo, escribe tu nombre y dibuja tu firma, sin crear cuenta.", button: "Abrir y firmar", note: "El enlace vale hasta {expires}. Si no esperabas esta solicitud, ignora el mensaje." },
    signed: { subject: "\"{file}\" fue firmado", title: "Documento firmado", intro: "{signer} firmó \"{file}\". {attached}", button: "Ver mis solicitudes", note: "El PDF final incluye una página de auditoría con fecha, IP y hashes SHA-256." },
    footer: "iloveyoupdf — herramientas PDF gratis, sin registro obligatorio.",
    fallback: "Si el botón no funciona, copia y pega esta dirección en el navegador:",
  },
  en: {
    verify: { subject: "Confirm your e-mail on iloveyoupdf", title: "Confirm your e-mail", intro: "Hi{name}! One last step: confirm this e-mail is yours to protect your account and be able to reset your password.", button: "Confirm e-mail", note: "The link is valid for 24 hours. If you didn't create an account, ignore this message." },
    reset: { subject: "Reset your iloveyoupdf password", title: "Reset your password", intro: "We got a request to change your account password. Click the button to choose a new one.", button: "Choose a new password", note: "The link is valid for 1 hour and works once. If it wasn't you, ignore it: your password stays the same." },
    signRequest: { subject: "{owner} asked you to sign \"{file}\"", title: "Signature request", intro: "{owner} asked you to sign \"{file}\". Open it, type your name and draw your signature — no account needed.", button: "Open and sign", note: "The link is valid until {expires}. If you weren't expecting this, ignore the message." },
    signed: { subject: "\"{file}\" was signed", title: "Document signed", intro: "{signer} signed \"{file}\". {attached}", button: "View my requests", note: "The final PDF includes an audit page with date, IP and SHA-256 hashes." },
    footer: "iloveyoupdf — free PDF tools, no sign-up required.",
    fallback: "If the button doesn't work, copy and paste this address into your browser:",
  },
};

export const ATTACHED: Record<MailLang, { yes: string; no: string }> = {
  "pt-BR": { yes: "O PDF assinado está anexado.", no: "O PDF assinado está disponível no seu painel." },
  es: { yes: "El PDF firmado va adjunto.", no: "El PDF firmado está disponible en tu panel." },
  en: { yes: "The signed PDF is attached.", no: "The signed PDF is available in your dashboard." },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fill = (s: string, v: Vars) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

export interface Rendered { subject: string; html: string; text: string }

/** `vars.url` is the button link; other vars fill the copy ({name}, {owner}, {file}, {expires}, {signer}, {attached}). */
export function renderMail(kind: MailKind, locale: string | null | undefined, vars: Vars & { url: string }): Rendered {
  const lang = mailLang(locale);
  const c = COPY[lang];
  const k = c[kind];
  const v = { ...vars, name: vars.name ? ` ${vars.name}` : "" };
  // subjects are plain text: strip line breaks so a file name can't inject headers
  const subject = fill(k.subject, v).replace(/[\r\n]+/g, " ").slice(0, 200);
  const base = siteUrl(vars.origin);
  const text = [k.title, "", fill(k.intro, v), "", `${k.button}: ${vars.url}`, "", fill(k.note, v), "", "—", c.footer, base].join("\n");
  const html = `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#FFF5F6;font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#1B2539">
<span style="display:none;max-height:0;overflow:hidden">${esc(fill(k.intro, v))}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFF5F6;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 10px 30px -12px rgba(27,37,57,.25)">
<tr><td style="background:#FF2D46;background-image:linear-gradient(135deg,#FF6B5B,#FF2D46);padding:28px 32px">
<a href="${esc(base)}" style="text-decoration:none;color:#ffffff;font-size:24px;font-weight:800;letter-spacing:-.5px"><img src="${esc(base)}/brand-symbol.png" width="32" height="32" alt="" style="vertical-align:middle;border-radius:10px;margin-right:10px;border:0;background:#ffffff;padding:3px">iloveyoupdf</a>
</td></tr>
<tr><td style="padding:32px">
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.2;color:#1B2539">${esc(k.title)}</h1>
<p style="margin:0 0 28px;font-size:16px;line-height:1.6;color:#33405a">${esc(fill(k.intro, v))}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:999px;background:#FF2D46;background-image:linear-gradient(135deg,#FF6B5B,#FF2D46)">
<a href="${esc(vars.url)}" style="display:inline-block;padding:14px 30px;color:#ffffff;font-weight:700;font-size:16px;text-decoration:none;border-radius:999px">${esc(k.button)}</a>
</td></tr></table>
<p style="margin:28px 0 0;font-size:14px;line-height:1.6;color:#5a6478">${esc(fill(k.note, v))}</p>
<p style="margin:20px 0 0;padding:14px 16px;background:#FFE3E7;border-radius:14px;font-size:13px;line-height:1.5;color:#1B2539">${esc(c.fallback)}<br><a href="${esc(vars.url)}" style="color:#D3122B;word-break:break-all">${esc(vars.url)}</a></p>
</td></tr>
<tr><td style="padding:20px 32px;background:#1B2539;color:#c9cfdb;font-size:12px;line-height:1.5">${esc(c.footer)}<br><a href="${esc(base)}" style="color:#FFE3E7">${esc(base.replace(/^https?:\/\//, ""))}</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}
