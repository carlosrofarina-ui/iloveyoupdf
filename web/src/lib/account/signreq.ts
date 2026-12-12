import { createHash, randomBytes } from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { db, schema } from "@/lib/db";
import type { SignField } from "@/lib/db/schema";
import { stampPdf, pageGeom } from "@/lib/sign/pdf";
import { viewSize } from "@/lib/sign/geometry";
import { get, put, removeDir, signPath, dataDir } from "./storage";
import path from "path";
import { rename, rm } from "fs/promises";

export const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
export const newToken = () => randomBytes(24).toString("base64url");
export const MAX_FIELDS = 20;
export const maxDays = () => Number(process.env.SIGN_REQUEST_MAX_DAYS ?? 30);

/** Fields are fractions of the displayed page (top-left origin); anything else is rejected. */
export function validFields(v: unknown, pageCount: number): SignField[] | null {
  if (!Array.isArray(v) || !v.length || v.length > MAX_FIELDS) return null;
  const out: SignField[] = [];
  for (const f of v) {
    if (typeof f !== "object" || f === null) return null;
    const { page, x, y, w, h } = f as Record<string, unknown>;
    const nums = [x, y, w, h];
    if (!Number.isInteger(page) || (page as number) < 0 || (page as number) >= pageCount) return null;
    if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    const [X, Y, W, H] = nums as number[];
    if (W < 0.01 || H < 0.005 || X < 0 || Y < 0 || X + W > 1.0001 || Y + H > 1.0001) return null;
    out.push({ page: page as number, x: X, y: Y, w: W, h: H });
  }
  return out;
}

export async function createRequest(ownerId: string, input: { fileName: string; pdf: Uint8Array; fields: unknown; days: number; signerEmail?: string | null; locale?: string | null }) {
  let pages: number;
  try {
    pages = (await PDFDocument.load(input.pdf, { ignoreEncryption: true })).getPageCount();
  } catch {
    return { error: "bad_type" as const };
  }
  const fields = validFields(input.fields, pages);
  if (!fields) return { error: "bad_fields" as const };
  const days = Math.min(Math.max(1, Math.round(input.days) || 7), maxDays());
  const [row] = await db().insert(schema.signRequests).values({
    ownerId,
    token: newToken(),
    fileName: input.fileName.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "documento.pdf",
    fields,
    expiresAt: new Date(Date.now() + days * 86_400_000),
    originalSha256: sha256(input.pdf),
    signerEmail: input.signerEmail || null,
    locale: input.locale?.slice(0, 10) || null,
  }).returning();
  await put(signPath(row.id, "original"), input.pdf);
  return { request: row };
}

export type PublicStatus = "pending" | "signed" | "expired";
export const statusOf = (r: { status: string; expiresAt: Date }): PublicStatus =>
  r.status === "signed" ? "signed" : r.expiresAt.getTime() < Date.now() ? "expired" : "pending";

export const ownerView = (r: typeof schema.signRequests.$inferSelect) => ({
  id: r.id, token: r.token, fileName: r.fileName, status: statusOf(r), fields: r.fields.length,
  createdAt: r.createdAt.toISOString(), expiresAt: r.expiresAt.toISOString(),
  signedAt: r.signedAt?.toISOString() ?? null, signerName: r.signerName, signerEmail: r.signerEmail, originalSha256: r.originalSha256, finalSha256: r.finalSha256,
});

export const listRequests = async (ownerId: string) =>
  (await db().select().from(schema.signRequests).where(eq(schema.signRequests.ownerId, ownerId)).orderBy(desc(schema.signRequests.createdAt)).limit(200)).map(ownerView);

export async function byToken(token: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const [r] = await db().select().from(schema.signRequests).where(eq(schema.signRequests.token, token));
  return r ?? null;
}

export async function ownedRequest(ownerId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db().select().from(schema.signRequests).where(and(eq(schema.signRequests.id, id), eq(schema.signRequests.ownerId, ownerId)));
  return r ?? null;
}

export async function deleteRequest(ownerId: string, id: string) {
  const r = await ownedRequest(ownerId, id);
  if (!r) return false;
  await db().delete(schema.signRequests).where(eq(schema.signRequests.id, r.id));
  await removeDir(path.dirname(signPath(r.id, "original")));
  return true;
}

export const originalPdf = (id: string) => get(signPath(id, "original"));
export const signedPdf = (id: string) => get(signPath(id, "signed"));

/** Signature image fitted (aspect kept, centred) inside a field box. */
function fitInBox(field: SignField, page: { w: number; h: number }, img: { w: number; h: number }) {
  const boxW = field.w * page.w, boxH = field.h * page.h;
  const s = Math.min(boxW / img.w, boxH / img.h);
  const w = (img.w * s) / page.w, h = (img.h * s) / page.h;
  return { x: field.x + (field.w - w) / 2, y: field.y + (field.h - h) / 2, w, h, angle: 0 };
}

const pngSize = (b: Uint8Array) => ({ w: new DataView(b.buffer, b.byteOffset).getUint32(16), h: new DataView(b.buffer, b.byteOffset).getUint32(20) });
const isPng = (b: Uint8Array) => b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

export interface AuditInfo { name: string; ip: string; at: Date; userAgent?: string }

/** Stamps the signature in every field, then appends an audit page. Returns the final PDF and both hashes. */
export async function buildSignedPdf(original: Uint8Array, fields: SignField[], png: Uint8Array, audit: AuditInfo & { fileName: string; requestId: string }) {
  const src = await PDFDocument.load(original, { ignoreEncryption: true });
  const geoms = src.getPages().map((p) => viewSize(pageGeom(p)));
  const img = pngSize(png);
  const stamped = await stampPdf(original, fields.map((f) => ({ page: f.page, ...fitInBox(f, { w: geoms[f.page].width, h: geoms[f.page].height }, img), bytes: png, mime: "image/png" as const })));
  const signedContentSha256 = sha256(stamped);
  const doc = await PDFDocument.load(stamped, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const page = doc.addPage([595.28, 841.89]);
  const ink = rgb(0.106, 0.145, 0.224), red = rgb(1, 0.176, 0.275);
  const latin = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
  let y = 780;
  page.drawRectangle({ x: 0, y: 821.89, width: 595.28, height: 20, color: red });
  page.drawText("iloveyoupdf - Registro de assinatura / Signature audit trail", { x: 50, y, size: 16, font: bold, color: ink });
  y -= 36;
  const row = (label: string, value: string, f = font) => {
    page.drawText(label, { x: 50, y, size: 10, font: bold, color: ink });
    page.drawText(latin(value), { x: 210, y, size: f === mono ? 8.5 : 10.5, font: f, color: ink, maxWidth: 340 });
    y -= 24;
  };
  const embeddedPng = await doc.embedPng(png);
  row("Documento / Document", audit.fileName);
  row("Pedido / Request ID", audit.requestId, mono);
  row("Assinado por / Signed by", audit.name);
  row("Data e hora / Date (UTC)", audit.at.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC"));
  row("IP", audit.ip);
  if (audit.userAgent) row("Navegador / Browser", audit.userAgent.slice(0, 90));
  row("Campos assinados / Fields", String(fields.length));
  row("SHA-256 original", sha256(original), mono);
  row("SHA-256 assinado*", signedContentSha256, mono);
  y -= 8;
  page.drawText("Assinatura / Signature:", { x: 50, y, size: 10, font: bold, color: ink });
  const sw = 200, sh = (img.h / img.w) * sw;
  page.drawImage(embeddedPng, { x: 210, y: y - sh + 10, width: sw, height: sh });
  y -= sh + 30;
  for (const line of [
    "* Hash do documento com as assinaturas, antes desta pagina de auditoria. O hash do arquivo final",
    "  (com esta pagina) fica registrado no painel do dono do documento.",
    "* Hash of the signed document before this audit page; the final file hash is kept in the owner's dashboard.",
    "Assinatura eletronica simples (Lei 14.063/2020, art. 4, I). Nao e assinatura digital ICP-Brasil.",
  ]) { page.drawText(line, { x: 50, y, size: 8, font, color: rgb(0.35, 0.38, 0.45) }); y -= 12; }
  const final = await doc.save();
  return { pdf: final, signedContentSha256, finalSha256: sha256(final) };
}

export type SignError = "not_found" | "expired" | "already_signed" | "bad_signature" | "bad_name";

/** Signs a pending request exactly once (row lock on status). */
export async function signRequest(token: string, input: { name: string; png: Uint8Array; ip: string; userAgent?: string }): Promise<{ error: SignError } | { ok: true; requestId: string }> {
  const r = await byToken(token);
  if (!r) return { error: "not_found" };
  const st = statusOf(r);
  if (st === "signed") return { error: "already_signed" };
  if (st === "expired") return { error: "expired" };
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) return { error: "bad_name" };
  if (!isPng(input.png) || input.png.length > 2_000_000) return { error: "bad_signature" };
  const at = new Date();
  const original = new Uint8Array(await originalPdf(r.id));
  const { pdf, finalSha256 } = await buildSignedPdf(original, r.fields, input.png, { name, ip: input.ip, at, userAgent: input.userAgent, fileName: r.fileName, requestId: r.id });
  // write aside first: only the signer whose DB update wins gets to publish the file
  const tmp = `${signPath(r.id, "signed")}.${randomBytes(6).toString("hex")}.tmp`;
  await put(tmp, pdf);
  const done = await db().update(schema.signRequests)
    .set({ status: "signed", signedAt: at, signerName: name, signerIp: input.ip, finalSha256 })
    .where(and(eq(schema.signRequests.id, r.id), eq(schema.signRequests.status, "pending"), sql`${schema.signRequests.expiresAt} > now()`))
    .returning({ id: schema.signRequests.id });
  if (!done.length) {
    await rm(tmp, { force: true });
    return { error: "already_signed" };
  }
  await rename(tmp, signPath(r.id, "signed"));
  return { ok: true, requestId: r.id };
}

/** Removes stored PDFs of requests whose row no longer exists. */
export async function cleanupSignOrphans() {
  const { readdir } = await import("fs/promises");
  let dirs: string[] = [];
  try { dirs = await readdir(path.join(dataDir(), "sign")); } catch { return 0; }
  const ids = new Set((await db().select({ id: schema.signRequests.id }).from(schema.signRequests)).map((r) => r.id));
  let n = 0;
  for (const d of dirs) if (!ids.has(d)) { await removeDir(path.join(dataDir(), "sign", d)); n++; }
  return n;
}
