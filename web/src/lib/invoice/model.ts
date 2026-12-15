/**
 * One row per document: every field records where it came from and how sure we are, so the
 * table can highlight what the user should check. No AI: codes are validated by their check
 * digits; text fields come from fixed rules over the DANFE/boleto layout.
 */
import { parseBoleto, type Boleto } from "./boleto";
import { parseKey, parseNfceQr, formatKey, formatDoc, UF, type NfeKey, type NfceQr } from "./nfe";

export type Source = "barcode" | "qr" | "text" | "ocr" | "manual";
export type Confidence = "high" | "medium" | "low";
export interface Cell { value: string; source: Source; confidence: Confidence }

export const COLUMNS = [
  "type", "issuer", "issuerDoc", "recipientDoc", "total", "date", "dueDate", "number", "series", "model", "uf", "key", "line", "bank", "status",
] as const;
export type Column = (typeof COLUMNS)[number];

export type DocType = "boleto" | "boleto-collection" | "nfe" | "nfce" | "unknown";
export interface InvoiceRow {
  id: string;
  /** File name or "câmera"/"colado": shown, never sent anywhere. */
  origin: string;
  docType: DocType;
  cells: Partial<Record<Column, Cell>>;
  /** All codes validated (check digits ok). */
  valid: boolean;
}

/** What one input produced: decoded codes (barcode/QR readers) and text (PDF layer or OCR). */
export interface Evidence {
  codes: { format?: string; raw: string; source?: "barcode" | "qr" }[];
  text?: string;
  textSource?: "text" | "ocr";
}

export const money = (cents: number) => (cents / 100).toFixed(2);
const brDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

const cell = (value: string, source: Source, confidence: Confidence): Cell => ({ value, source, confidence });

let seq = 0;
export const newId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;

// ── Text rules (DANFE, DANFE NFC-e, boleto) ──

/** Brazilian amount "1.234,56" → cents. */
export function parseAmount(s: string): number | null {
  const m = /(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})(?!\d)/.exec(s);
  return m ? Number(m[1].replace(/\./g, "")) * 100 + Number(m[2]) : null;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/** First amount after any of the labels (same line or the next one). */
function amountAfter(lines: string[], labels: RegExp): number | null {
  for (let i = 0; i < lines.length; i++) {
    const m = labels.exec(norm(lines[i]));
    if (!m) continue;
    const rest = lines[i].slice(m.index + m[0].length);
    const v = parseAmount(rest) ?? parseAmount(lines[i + 1] ?? "");
    if (v !== null) return v;
  }
  return null;
}

const DATE = /(\d{2})[/.-](\d{2})[/.-](\d{4})/;
function dateAfter(lines: string[], labels: RegExp): string | null {
  for (let i = 0; i < lines.length; i++) {
    const m = labels.exec(norm(lines[i]));
    if (!m) continue;
    const d = DATE.exec(lines[i].slice(m.index)) ?? DATE.exec(lines[i + 1] ?? "");
    if (d) return `${d[3]}-${d[2]}-${d[1]}`;
  }
  return null;
}

const DOC_RE = /\b(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/g;
const digitsOf = (s: string) => s.replace(/\D/g, "");

export interface TextFields {
  issuer?: string;
  issuerDoc?: string;
  recipientDoc?: string;
  totalCents?: number;
  issueDate?: string;
  dueDate?: string;
  number?: string;
  series?: string;
  isNfce?: boolean;
}

/** Fixed rules over the printed layout. Every value here is "text" with medium confidence. */
export function parseDanfeText(text: string, issuerDocHint?: string): TextFields {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const all = norm(lines.join("\n"));
  const out: TextFields = {};
  out.isNfce = /NFC-?E|NOTA FISCAL DE CONSUMIDOR/.test(all);

  // issuer: DANFE stub "RECEBEMOS DE <RAZÃO SOCIAL> OS PRODUTOS…"; else the line before the issuer's CNPJ
  const stub = /RECEBEMOS DE (.+?) OS PRODUTOS/.exec(all.replace(/\n/g, " "));
  if (stub) out.issuer = stub[1].trim();
  // the issuer's CNPJ: the hint (from the key) or the first one printed
  const docs = [...lines.join("\n").matchAll(DOC_RE)].map((m) => ({ d: digitsOf(m[1]), at: m.index ?? 0 }));
  const issuerDoc = issuerDocHint ?? docs.find((x) => x.d.length === 14)?.d;
  if (issuerDoc) out.issuerDoc = issuerDoc;
  if (!out.issuer && issuerDoc) {
    const i = lines.findIndex((l) => digitsOf(l).includes(issuerDoc));
    for (let j = i - 1; j >= 0 && j >= i - 3; j--) {
      const l = lines[j];
      if (/[A-Za-zÀ-ú]{3}/.test(l) && !/DANFE|DOCUMENTO AUXILIAR|NOTA FISCAL|CNPJ|ENDERE|IDENTIFICA/.test(norm(l))) { out.issuer = l; break; }
    }
  }

  // recipient: first CNPJ/CPF after "DESTINATÁRIO" / "CONSUMIDOR" that isn't the issuer's
  const destAt = lines.findIndex((l) => /DESTINATARIO|CONSUMIDOR\s*(CPF|CNPJ|:)|CPF DO CONSUMIDOR/.test(norm(l)));
  if (destAt >= 0) {
    for (const l of lines.slice(destAt, destAt + 6)) {
      const m = [...l.matchAll(DOC_RE)].map((x) => digitsOf(x[1])).find((d) => d !== issuerDoc);
      if (m) { out.recipientDoc = m; break; }
    }
  }

  const total = amountAfter(lines, /VALOR TOTAL DA NOTA|VALOR A PAGAR|VALOR TOTAL R\$|VALOR TOTAL DA NFC-?E|VALOR DO DOCUMENTO|\(=\) VALOR COBRADO/);
  if (total !== null) out.totalCents = total;
  const issued = dateAfter(lines, /DATA (DA|DE) EMISSAO|EMISSAO:?|DATA DO DOCUMENTO/);
  if (issued) out.issueDate = issued;
  const due = dateAfter(lines, /VENCIMENTO/);
  if (due) out.dueDate = due;
  const num = /N[º°O.]\s*:?\s*(\d{1,3}(?:\.\d{3})+|\d{1,9})/.exec(all);
  if (num) out.number = String(Number(num[1].replace(/\./g, "")));
  const ser = /SERIE:?\s*(\d{1,3})/.exec(all);
  if (ser) out.series = String(Number(ser[1]));
  return out;
}

// ── Finding codes inside text ──

/** Linhas digitáveis, barcodes and keys printed as text (any spacing/punctuation), validated. */
export function findCodes(text: string): { boletos: Boleto[]; keys: NfeKey[]; qrs: NfceQr[] } {
  const boletos: Boleto[] = [];
  const keys: NfeKey[] = [];
  const qrs: NfceQr[] = [];
  const seen = new Set<string>();
  for (const u of text.match(/https?:\/\/\S+[?&](p|chNFe)=\S+/gi) ?? []) {
    const q = parseNfceQr(u);
    if (q && !seen.has(q.key)) { seen.add(q.key); qrs.push(q); }
  }
  for (const m of text.matchAll(/\d[\d .\-\n]{42,80}\d/g)) {
    const d = digitsOf(m[0]);
    // try every window of a plausible length, longest first, so a line beats a shorter match
    // inside it; digits already used by a match are never reused
    const used = new Array<boolean>(d.length).fill(false);
    const take = (i: number, len: number) => { for (let j = i; j < i + len; j++) used[j] = true; };
    for (const len of [48, 47, 44]) {
      for (let i = 0; i + len <= d.length; i++) {
        if (used.slice(i, i + len).some(Boolean)) continue;
        const w = d.slice(i, i + len);
        if (len === 44) {
          const k = parseKey(w);
          if (k.ok && (k.nfe.model === "55" || k.nfe.model === "65")) {
            take(i, len);
            if (!seen.has(w)) { seen.add(w); keys.push(k.nfe); }
            continue;
          }
        }
        const b = parseBoleto(w);
        if (b.ok) {
          take(i, len);
          if (!seen.has(b.boleto.barcode)) { seen.add(b.boleto.barcode); boletos.push(b.boleto); }
        }
      }
    }
  }
  return { boletos, keys, qrs };
}

// ── Building rows ──

function boletoRow(b: Boleto, src: Source, origin: string, text?: TextFields, textSrc: Source = "text"): InvoiceRow {
  const c: InvoiceRow["cells"] = {
    type: cell(b.kind === "bank" ? "Boleto" : `Boleto de arrecadação${b.segmentName ? ` (${b.segmentName})` : ""}`, src, "high"),
    line: cell(b.lineFormatted, src, "high"),
    key: cell(b.barcode, src, "high"),
    status: cell("ok", src, "high"),
  };
  if (b.bankCode) c.bank = cell(`${b.bankCode}${b.bankName ? ` ${b.bankName}` : ""}`, src, b.bankName ? "high" : "medium");
  if (b.valueCents !== undefined && b.valueCents > 0) c.total = cell(money(b.valueCents), src, "high");
  else if (text?.totalCents) c.total = cell(money(text.totalCents), textSrc, "medium");
  // fator → two candidate cycles; when the printed date agrees, it's certain
  if (b.dueDate) c.dueDate = cell(b.dueDate, src, text?.dueDate && text.dueDate !== b.dueDate ? "low" : text?.dueDate ? "high" : "medium");
  else if (text?.dueDate) c.dueDate = cell(text.dueDate, textSrc, "low");
  if (text?.issuer) c.issuer = cell(text.issuer, textSrc, "low");
  return { id: newId(), origin, docType: b.kind === "bank" ? "boleto" : "boleto-collection", cells: c, valid: true };
}

function nfeRow(k: NfeKey, src: Source, origin: string, qr?: NfceQr, text?: TextFields, textSrc: Source = "text"): InvoiceRow {
  const nfce = k.model === "65";
  const c: InvoiceRow["cells"] = {
    type: cell(nfce ? "NFC-e" : k.model === "55" ? "NF-e" : `Modelo ${k.model}`, src, "high"),
    key: cell(formatKey(k.key), src, "high"),
    issuerDoc: cell(formatDoc(k.issuerDoc), src, "high"),
    model: cell(k.model, src, "high"),
    series: cell(k.series, src, "high"),
    number: cell(k.number, src, "high"),
    uf: cell(k.uf ?? UF[k.ufCode] ?? k.ufCode, src, "high"),
    status: cell("ok", src, "high"),
  };
  // issue month from the key; the day from the QR (offline) or the printed date
  let date: Cell = cell(k.yearMonth, src, "medium");
  if (qr?.issueDate) date = cell(qr.issueDate, "qr", "high");
  else if (text?.issueDate?.startsWith(k.yearMonth)) date = cell(text.issueDate, textSrc, "high");
  else if (qr?.issueDay) date = cell(`${k.yearMonth}-${qr.issueDay}`, "qr", "high");
  else if (text?.issueDate) date = cell(text.issueDate, textSrc, "low");
  c.date = date;
  if (qr?.totalCents !== undefined) c.total = cell(money(qr.totalCents), "qr", "high");
  else if (text?.totalCents !== undefined) c.total = cell(money(text.totalCents), textSrc, "medium");
  if (qr?.recipientDoc) c.recipientDoc = cell(formatDoc(qr.recipientDoc), "qr", "high");
  else if (text?.recipientDoc) c.recipientDoc = cell(formatDoc(text.recipientDoc), textSrc, "medium");
  if (text?.issuer) c.issuer = cell(text.issuer, textSrc, "medium");
  return { id: newId(), origin, docType: nfce ? "nfce" : "nfe", cells: c, valid: true };
}

/** Rows for one input: one per distinct document found (a PDF may hold several boletos). */
export function rowsFromEvidence(ev: Evidence, origin: string): InvoiceRow[] {
  const textSrc: Source = ev.textSource === "ocr" ? "ocr" : "text";
  const rows: InvoiceRow[] = [];
  const done = new Set<string>();
  const qrs: NfceQr[] = [];
  const keys: { k: NfeKey; src: Source }[] = [];
  const boletos: { b: Boleto; src: Source }[] = [];
  for (const c of ev.codes) {
    const q = c.source === "qr" || /^https?:|chNFe=|\|/.test(c.raw) ? parseNfceQr(c.raw) : null;
    if (q) { qrs.push(q); continue; }
    const k = parseKey(c.raw);
    if (k.ok) { keys.push({ k: k.nfe, src: "barcode" }); continue; }
    const b = parseBoleto(c.raw);
    if (b.ok) boletos.push({ b: b.boleto, src: "barcode" });
  }
  const found = ev.text ? findCodes(ev.text) : { boletos: [], keys: [], qrs: [] };
  for (const q of found.qrs) qrs.push(q);
  for (const k of found.keys) keys.push({ k, src: textSrc });
  for (const b of found.boletos) boletos.push({ b, src: textSrc });

  const single = new Set([...qrs.map((q) => q.key), ...keys.map((x) => x.k.key), ...boletos.map((x) => x.b.barcode)]).size <= 1;
  for (const q of qrs) {
    if (done.has(q.key)) continue;
    done.add(q.key);
    const k = parseKey(q.key);
    if (!k.ok) continue;
    const t = ev.text && single ? parseDanfeText(ev.text, k.nfe.issuerDoc) : undefined;
    rows.push(nfeRow(k.nfe, "qr", origin, q, t, textSrc));
  }
  for (const { k, src } of keys) {
    if (done.has(k.key)) continue;
    done.add(k.key);
    const t = ev.text && single ? parseDanfeText(ev.text, k.issuerDoc) : undefined;
    rows.push(nfeRow(k, src, origin, undefined, t, textSrc));
  }
  for (const { b, src } of boletos) {
    if (done.has(b.barcode)) continue;
    done.add(b.barcode);
    rows.push(boletoRow(b, src, origin, ev.text && single ? parseDanfeText(ev.text) : undefined, textSrc));
  }
  if (!rows.length && ev.text?.trim()) {
    // nothing validated: keep what the text rules found, all marked low for checking
    const t = parseDanfeText(ev.text);
    const c: InvoiceRow["cells"] = { type: cell("?", textSrc, "low"), status: cell("no-code", textSrc, "low") };
    if (t.issuer) c.issuer = cell(t.issuer, textSrc, "low");
    if (t.issuerDoc) c.issuerDoc = cell(formatDoc(t.issuerDoc), textSrc, "low");
    if (t.recipientDoc) c.recipientDoc = cell(formatDoc(t.recipientDoc), textSrc, "low");
    if (t.totalCents !== undefined) c.total = cell(money(t.totalCents), textSrc, "low");
    if (t.issueDate) c.date = cell(t.issueDate, textSrc, "low");
    if (t.dueDate) c.dueDate = cell(t.dueDate, textSrc, "low");
    if (t.number) c.number = cell(t.number, textSrc, "low");
    rows.push({ id: newId(), origin, docType: "unknown", cells: c, valid: false });
  }
  return rows;
}

/** A typed/pasted code: linha digitável, barcode digits, chave or QR URL. */
export function rowFromTyped(input: string, origin: string): InvoiceRow | { error: "length" | "dv" | "format" } {
  const s = input.trim();
  const q = /^https?:|chNFe=|\|/.test(s) ? parseNfceQr(s) : null;
  if (q) return rowsFromEvidence({ codes: [{ raw: s, source: "qr" }] }, origin)[0];
  const k = parseKey(s);
  if (k.ok) return nfeRow(k.nfe, "manual", origin);
  const b = parseBoleto(s);
  if (b.ok) return boletoRow(b.boleto, "manual", origin);
  // report the most useful error: a 44-position input failing both DVs is a "dv" error
  return { error: k.error === "dv" || (b as { error: "length" | "dv" | "format" }).error === "dv" ? "dv" : (b as { error: "length" | "format" }).error };
}

export { brDate };

/** Rows → sheet for export: the total becomes a number, dates dd/mm/yyyy, plus the input's name. */
export function toSheet(rows: InvoiceRow[], labels: Record<Column | "origin", string>) {
  const header = [...COLUMNS.map((c) => labels[c]), labels.origin];
  const body = rows.map((r) => [
    ...COLUMNS.map((c) => {
      const v = r.cells[c]?.value ?? "";
      if (c === "total" && /^\d+(\.\d+)?$/.test(v)) return Number(v);
      if (c === "date" || c === "dueDate") return brDate(v);
      return v;
    }),
    r.origin,
  ]);
  return { header, rows: body };
}
