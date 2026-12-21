/**
 * DANFE preview (A4 portrait) from the parsed XML, drawn with pdf-lib, in the browser.
 * NF-e: canhoto, emitente/DANFE/chave (Code 128C), destinatário, fatura, impostos, transportador, produtos,
 * dados adicionais; NFC-e: the same data in the DANFE NFC-e order, with the consulta QR Code.
 * Every page carries a footer saying this is an auxiliary view, not the taxpayer's official DANFE.
 */
import { PDFDocument, StandardFonts, rgb, degrees, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { code128Widths } from "./code128";
import { FREIGHT, PAYMENT, type Danfe, type Item } from "./nfe-xml";
import { formatDoc, formatKey } from "@/lib/invoice/nfe";

const W = 595.28, H = 841.89, M = 14, CW = W - 2 * M;
const FOOT = 54; // disclaimer, page number and full logo
const BLACK = rgb(0, 0, 0), GRAY = rgb(0.35, 0.35, 0.35), LIGHT = rgb(0.85, 0.85, 0.85);
export const DISCLAIMER = "Visualização auxiliar gerada a partir do XML (iloveyoupdf). Não substitui o DANFE oficial emitido pelo contribuinte; confira a autenticidade no portal da NF-e.";

/* ---------- text helpers ---------- */
const WINANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
/** Keeps what Helvetica (WinAnsi) can draw; strips other accents, replaces the rest. */
export function safe(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC").replace(/[\r\t]/g, " ")) {
    const c = ch.codePointAt(0)!;
    if (ch === "\n" || (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WINANSI_EXTRA.includes(ch)) out += ch;
    else { const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, ""); out += /^[\x20-\x7e]+$/.test(base) ? base : "?"; }
  }
  return out;
}
export const money = (v: string, dec = 2) => {
  if (v === "" || v == null || !Number.isFinite(Number(v))) return "";
  const [i, f = ""] = Number(v).toFixed(dec).split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (dec ? "," + f : "");
};
/** Quantity with the XML's own decimals (2 to 4). */
const qty = (v: string) => money(v, Math.min(4, Math.max(2, (v.split(".")[1] ?? "").replace(/0+$/, "").length)));
export const date = (v: string) => (/^(\d{4})-(\d{2})-(\d{2})/.exec(v) ? v.slice(8, 10) + "/" + v.slice(5, 7) + "/" + v.slice(0, 4) : "");
export const time = (v: string) => (/T(\d{2}:\d{2}:\d{2})/.exec(v)?.[1] ?? "");
const cep = (v: string) => (v.length === 8 ? `${v.slice(0, 5)}-${v.slice(5)}` : v);
const doc = (v: string) => (/^\d+$/.test(v) || /^[0-9A-Z]{12}\d{2}$/.test(v) ? formatDoc(v) : v);
const nf = (n: string) => n.padStart(9, "0").replace(/(\d{3})(\d{3})(\d{3})/, "$1.$2.$3");

interface Ctx { page: PDFPage; f: PDFFont; b: PDFFont }

function fit(font: PDFFont, s: string, size: number, w: number): string {
  let t = safe(s).replace(/\n/g, " ");
  if (font.widthOfTextAtSize(t, size) <= w) return t;
  while (t && font.widthOfTextAtSize(t + "…", size) > w) t = t.slice(0, -1);
  return t + "…";
}
export function wrap(font: PDFFont, s: string, size: number, w: number): string[] {
  const out: string[] = [];
  for (const para of safe(s).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(tryLine, size) <= w) { line = tryLine; continue; }
      if (line) out.push(line);
      line = word;
      while (font.widthOfTextAtSize(line, size) > w) { // a single long word
        let k = line.length;
        while (k > 1 && font.widthOfTextAtSize(line.slice(0, k), size) > w) k--;
        out.push(line.slice(0, k)); line = line.slice(k);
      }
    }
    out.push(line);
  }
  return out;
}
/** y is measured from the top of the page. */
function text(c: Ctx, s: string, x: number, y: number, size: number, o: { bold?: boolean; w?: number; align?: "l" | "c" | "r"; color?: typeof BLACK } = {}) {
  const font = o.bold ? c.b : c.f;
  const t = o.w ? fit(font, s, size, o.w) : safe(s);
  const tw = font.widthOfTextAtSize(t, size);
  const dx = o.align === "c" && o.w ? (o.w - tw) / 2 : o.align === "r" && o.w ? o.w - tw : 0;
  c.page.drawText(t, { x: x + dx, y: H - y - size, size, font, color: o.color ?? BLACK });
}
function rect(c: Ctx, x: number, y: number, w: number, h: number, fill?: typeof BLACK) {
  c.page.drawRectangle({ x, y: H - y - h, width: w, height: h, borderColor: fill ? undefined : BLACK, borderWidth: fill ? 0 : 0.6, color: fill });
}
/** A labelled DANFE field: small caption at the top, value below. */
function field(c: Ctx, x: number, y: number, w: number, h: number, label: string, value: string, o: { align?: "l" | "c" | "r"; bold?: boolean; size?: number } = {}) {
  rect(c, x, y, w, h);
  text(c, label, x + 2, y + 1.5, 5, { w: w - 4, color: GRAY });
  text(c, value, x + 2, y + h - (o.size ?? 7.5) - 2.5, o.size ?? 7.5, { w: w - 4, align: o.align, bold: o.bold });
}
/** Fields in a row; widths are fractions of `w` when they add up to ~1, or points otherwise. */
function row(c: Ctx, y: number, h: number, cells: [string, string, number, ("l" | "c" | "r")?][], x0 = M, w = CW) {
  const total = cells.reduce((s, x) => s + x[2], 0);
  let x = x0;
  for (const [label, value, cw, align] of cells) { const ww = (cw / total) * w; field(c, x, y, ww, h, label, value, { align }); x += ww; }
}
const section = (c: Ctx, y: number, title: string) => text(c, title, M, y + 1, 6, { bold: true });

function barcode(c: Ctx, data: string, x: number, y: number, w: number, h: number) {
  const mods = code128Widths(data);
  const total = mods.reduce((s, n) => s + n, 0);
  const unit = w / total;
  let cx = x;
  mods.forEach((n, i) => { if (i % 2 === 0) c.page.drawRectangle({ x: cx, y: H - y - h, width: n * unit, height: h, color: BLACK }); cx += n * unit; });
}
function qr(c: Ctx, data: string, x: number, y: number, size: number) {
  const m = QRCode.create(data, { errorCorrectionLevel: "M" }).modules;
  const u = size / (m.size + 8);
  for (let r = 0; r < m.size; r++) for (let k = 0; k < m.size; k++) {
    if (m.data[r * m.size + k]) c.page.drawRectangle({ x: x + (k + 4) * u, y: H - y - (r + 5) * u, width: u + 0.02, height: u + 0.02, color: BLACK });
  }
}
function stamp(c: Ctx, d: Danfe) {
  const label = d.env === "2" ? "SEM VALOR FISCAL" : d.warnings.includes("noProtocol") ? "SEM PROTOCOLO DE AUTORIZAÇÃO" : d.warnings.includes("notAuthorized") ? "NÃO AUTORIZADA" : "";
  if (!label) return;
  const size = label.length > 18 ? 34 : 54;
  const tw = c.b.widthOfTextAtSize(safe(label), size);
  c.page.drawText(safe(label), { x: W / 2 - (tw / 2) * 0.7, y: H / 2 - (tw / 2) * 0.7, size, font: c.b, color: LIGHT, rotate: degrees(45), opacity: 0.6 });
}
function footer(c: Ctx, page: number, pages: number) {
  const lines = wrap(c.f, DISCLAIMER, 6, CW - 50);
  lines.forEach((l, i) => text(c, l, M, H - M - FOOT + 4 + i * 7.5, 6, { color: GRAY }));
  text(c, `${page}/${pages}`, W - M - 40, H - M - FOOT + 4, 6, { w: 40, align: "r", color: GRAY });
}

/* ---------- NF-e (modelo 55) ---------- */
const COLS: [string, number, "l" | "c" | "r", (i: Item) => string][] = [
  ["CÓDIGO", 50, "l", (i) => i.code], ["DESCRIÇÃO DO PRODUTO / SERVIÇO", 151, "l", (i) => i.desc], ["NCM/SH", 38, "c", (i) => i.ncm],
  ["CST", 22, "c", (i) => i.cst], ["CFOP", 24, "c", (i) => i.cfop], ["UN", 22, "c", (i) => i.unit], ["QUANT.", 38, "r", (i) => qty(i.qty)],
  ["V. UNIT.", 42, "r", (i) => qty(i.unitPrice)], ["V. TOTAL", 42, "r", (i) => money(i.total)], ["BC ICMS", 38, "r", (i) => money(i.bcIcms)],
  ["V. ICMS", 32, "r", (i) => money(i.vIcms)], ["V. IPI", 28, "r", (i) => money(i.vIpi)], ["%ICMS", 22, "r", (i) => money(i.pIcms)], ["%IPI", 18, "r", (i) => money(i.pIpi)],
];
const ITEM_SIZE = 6, ITEM_LH = 7.2;

function header55(c: Ctx, d: Danfe, y: number, page: number, pages: number): number {
  const h = 112;
  const ew = 232, dw = 106, kw = CW - ew - dw;
  // emitente
  rect(c, M, y, ew, h);
  text(c, "IDENTIFICAÇÃO DO EMITENTE", M + 2, y + 2, 5, { color: GRAY });
  let ty = y + 14;
  for (const l of wrap(c.b, d.issuer.name, 10, ew - 10).slice(0, 3)) { text(c, l, M + 5, ty, 10, { bold: true, w: ew - 10, align: "c" }); ty += 12; }
  ty += 3;
  const addr = [d.issuer.street, d.issuer.district, `${d.issuer.city} - ${d.issuer.uf}`, d.issuer.cep && `CEP ${cep(d.issuer.cep)}`, d.issuer.phone && `Fone ${d.issuer.phone}`].filter(Boolean).join(" · ");
  for (const l of wrap(c.f, addr, 7, ew - 10).slice(0, 5)) { text(c, l, M + 5, ty, 7, { w: ew - 10, align: "c" }); ty += 9; }
  // DANFE box
  const dx = M + ew;
  rect(c, dx, y, dw, h);
  text(c, "DANFE", dx, y + 6, 13, { bold: true, w: dw, align: "c" });
  text(c, "Documento Auxiliar da", dx, y + 22, 6.5, { w: dw, align: "c" });
  text(c, "Nota Fiscal Eletrônica", dx, y + 30, 6.5, { w: dw, align: "c" });
  text(c, "0 - ENTRADA", dx + 8, y + 44, 6.5); text(c, "1 - SAÍDA", dx + 8, y + 53, 6.5);
  rect(c, dx + dw - 26, y + 43, 16, 16); text(c, d.direction, dx + dw - 26, y + 46, 11, { bold: true, w: 16, align: "c" });
  text(c, `Nº ${nf(d.number)}`, dx, y + 68, 8.5, { bold: true, w: dw, align: "c" });
  text(c, `SÉRIE ${d.series.padStart(3, "0")}`, dx, y + 80, 8.5, { bold: true, w: dw, align: "c" });
  text(c, `FOLHA ${page}/${pages}`, dx, y + 94, 7.5, { w: dw, align: "c" });
  // chave
  const kx = dx + dw;
  rect(c, kx, y, kw, 46);
  barcode(c, d.key, kx + 10, y + 6, kw - 20, 34);
  field(c, kx, y + 46, kw, 24, "CHAVE DE ACESSO", formatKey(d.key), { align: "c", bold: true, size: 7.6 });
  rect(c, kx, y + 70, kw, h - 70);
  text(c, "Consulta de autenticidade no portal nacional da NF-e", kx, y + 79, 7, { w: kw, align: "c" });
  text(c, "www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora", kx, y + 89, 7, { w: kw, align: "c" });
  y += h;
  const prot = d.protocol ? `${d.protocol.number}  ${date(d.protocol.at)} ${time(d.protocol.at)}` : "SEM PROTOCOLO NO XML";
  row(c, y, 22, [["NATUREZA DA OPERAÇÃO", d.natOp, 0.6], ["PROTOCOLO DE AUTORIZAÇÃO DE USO", prot, 0.4, "c"]]);
  y += 22;
  row(c, y, 22, [["INSCRIÇÃO ESTADUAL", d.issuer.ie ?? "", 1], ["INSCRIÇÃO ESTADUAL DO SUBST. TRIBUT.", d.issuer.iest ?? "", 1], [d.issuer.doc.length === 11 ? "CPF" : "CNPJ", doc(d.issuer.doc), 1]]);
  return y + 22;
}

function itemsHeader(c: Ctx, y: number): number {
  let x = M;
  for (const [label, w] of COLS) {
    rect(c, x, y, w, 14);
    for (const [i, l] of wrap(c.f, label, 5, w - 2).slice(0, 2).entries()) text(c, l, x + 1, y + 2 + i * 5.5, 5, { w: w - 2, align: "c", color: GRAY });
    x += w;
  }
  return y + 14;
}
function itemHeight(c: Ctx, it: Item): number {
  return wrap(c.f, it.desc, ITEM_SIZE, COLS[1][1] - 4).length * ITEM_LH + 3;
}
function itemRow(c: Ctx, it: Item, y: number, h: number) {
  let x = M;
  for (const [, w, align, get] of COLS) {
    c.page.drawLine({ start: { x, y: H - y }, end: { x, y: H - y - h }, thickness: 0.4, color: GRAY });
    if (get === COLS[1][3]) wrap(c.f, it.desc, ITEM_SIZE, w - 4).forEach((l, i) => text(c, l, x + 2, y + 1.5 + i * ITEM_LH, ITEM_SIZE));
    else text(c, get(it), x + 1.5, y + 1.5, ITEM_SIZE, { w: w - 3, align });
    x += w;
  }
  c.page.drawLine({ start: { x, y: H - y }, end: { x, y: H - y - h }, thickness: 0.4, color: GRAY });
  c.page.drawLine({ start: { x: M, y: H - y - h }, end: { x: M + CW, y: H - y - h }, thickness: 0.2, color: LIGHT });
}

function firstPageBlocks(c: Ctx, d: Danfe, y: number): number {
  // destinatário
  const r = d.recipient;
  section(c, y, "DESTINATÁRIO / REMETENTE"); y += 9;
  row(c, y, 22, [["NOME / RAZÃO SOCIAL", r?.name ?? "", 0.55], ["CNPJ / CPF", r ? doc(r.doc) : "", 0.27, "c"], ["DATA DA EMISSÃO", date(d.issuedAt), 0.18, "c"]]); y += 22;
  row(c, y, 22, [["ENDEREÇO", r?.street ?? "", 0.45], ["BAIRRO / DISTRITO", r?.district ?? "", 0.25], ["CEP", r ? cep(r.cep) : "", 0.12, "c"], ["DATA DA SAÍDA/ENTRADA", date(d.exitAt), 0.18, "c"]]); y += 22;
  row(c, y, 22, [["MUNICÍPIO", r?.city ?? "", 0.35], ["FONE / FAX", r?.phone ?? "", 0.2], ["UF", r?.uf ?? "", 0.06, "c"], ["INSCRIÇÃO ESTADUAL", r?.ie ?? "", 0.21], ["HORA DA SAÍDA/ENTRADA", time(d.exitAt), 0.18, "c"]]); y += 22;
  // fatura / duplicatas
  if (d.bills.length || d.invoice) {
    section(c, y + 2, "FATURA / DUPLICATAS"); y += 11;
    const per = 6, cw = CW / per;
    const bills = d.bills.length ? d.bills : [{ number: d.invoice!.number, due: "", value: d.invoice!.net }];
    for (let i = 0; i < bills.length; i += per) {
      bills.slice(i, i + per).forEach((b, k) => {
        rect(c, M + k * cw, y, cw, 24);
        text(c, `Nº ${b.number}`, M + k * cw + 2, y + 2, 6, { w: cw - 4 });
        text(c, `Venc. ${date(b.due)}`, M + k * cw + 2, y + 9, 6, { w: cw - 4 });
        text(c, `R$ ${money(b.value)}`, M + k * cw + 2, y + 16, 6, { w: cw - 4, bold: true });
      });
      y += 24;
      if (i >= per * 2) break; // at most 3 rows on the DANFE; the rest is in the XML
    }
  }
  // impostos
  const t = d.totals;
  section(c, y + 2, "CÁLCULO DO IMPOSTO"); y += 11;
  row(c, y, 22, [["BASE DE CÁLC. DO ICMS", money(t.vBC), 1, "r"], ["VALOR DO ICMS", money(t.vICMS), 1, "r"], ["BASE DE CÁLC. ICMS S.T.", money(t.vBCST), 1, "r"],
    ["VALOR DO ICMS SUBST.", money(t.vST), 1, "r"], ["V. APROX. TRIBUTOS", money(t.vTotTrib), 1, "r"], ["VALOR TOTAL DOS PRODUTOS", money(t.vProd), 1, "r"]]); y += 22;
  row(c, y, 22, [["VALOR DO FRETE", money(t.vFrete), 1, "r"], ["VALOR DO SEGURO", money(t.vSeg), 1, "r"], ["DESCONTO", money(t.vDesc), 1, "r"],
    ["OUTRAS DESPESAS", money(t.vOutro), 1, "r"], ["VALOR TOTAL DO IPI", money(t.vIPI), 1, "r"], ["VALOR TOTAL DA NOTA", money(t.vNF), 1, "r"]]); y += 22;
  // transportador
  const tr = d.transport;
  section(c, y + 2, "TRANSPORTADOR / VOLUMES TRANSPORTADOS"); y += 11;
  row(c, y, 22, [["NOME / RAZÃO SOCIAL", tr.name, 190], ["FRETE POR CONTA", FREIGHT[tr.mode] ?? tr.mode, 95], ["CÓDIGO ANTT", tr.rntc, 62], ["PLACA DO VEÍCULO", tr.plate, 60], ["UF", tr.plateUf, 25, "c"], ["CNPJ / CPF", tr.doc ? doc(tr.doc) : "", 135]]); y += 22;
  row(c, y, 22, [["ENDEREÇO", tr.address, 250], ["MUNICÍPIO", tr.city, 160], ["UF", tr.uf, 25, "c"], ["INSCRIÇÃO ESTADUAL", tr.ie, 132]]); y += 22;
  const vs = tr.volumes;
  const sum = (k: "qty" | "net" | "gross", dec: number) => (vs.some((v) => v[k]) ? money(String(vs.reduce((s, v) => s + (Number(v[k]) || 0), 0)), dec) : "");
  const join = (k: "kind" | "brand" | "numbering") => [...new Set(vs.map((v) => v[k]).filter(Boolean))].join(", ");
  row(c, y, 22, [["QUANTIDADE", sum("qty", 0), 1, "r"], ["ESPÉCIE", join("kind"), 1], ["MARCA", join("brand"), 1], ["NUMERAÇÃO", join("numbering"), 1], ["PESO BRUTO", sum("gross", 3), 1, "r"], ["PESO LÍQUIDO", sum("net", 3), 1, "r"]]);
  return y + 22;
}

const ADIC_H = 86;
function additional(c: Ctx, d: Danfe, y: number) {
  section(c, y, "DADOS ADICIONAIS"); y += 9;
  const lw = CW * 0.66;
  rect(c, M, y, lw, ADIC_H - 9); rect(c, M + lw, y, CW - lw, ADIC_H - 9);
  text(c, "INFORMAÇÕES COMPLEMENTARES", M + 2, y + 1.5, 5, { color: GRAY });
  text(c, "RESERVADO AO FISCO", M + lw + 2, y + 1.5, 5, { color: GRAY });
  const max = Math.floor((ADIC_H - 18) / 6.6);
  const cpl = wrap(c.f, d.extraInfo, 5.8, lw - 6);
  cpl.slice(0, max).forEach((l, i) => text(c, i === max - 1 && cpl.length > max ? l + " (continua no XML)" : l, M + 3, y + 8 + i * 6.6, 5.8, { w: lw - 6 }));
  wrap(c.f, d.fiscoInfo, 5.8, CW - lw - 6).slice(0, max).forEach((l, i) => text(c, l, M + lw + 3, y + 8 + i * 6.6, 5.8));
}

function canhoto(c: Ctx, d: Danfe, y: number): number {
  const rw = 100, lw = CW - rw;
  rect(c, M, y, lw, 20);
  const r = d.recipient;
  const msg = `RECEBEMOS DE ${d.issuer.name} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO. EMISSÃO: ${date(d.issuedAt)} · VALOR TOTAL: R$ ${money(d.totals.vNF)}${r ? ` · DESTINATÁRIO: ${r.name}` : ""}`;
  wrap(c.f, msg, 5.5, lw - 6).slice(0, 3).forEach((l, i) => text(c, l, M + 3, y + 2 + i * 6, 5.5));
  field(c, M, y + 20, 110, 20, "DATA DE RECEBIMENTO", "");
  field(c, M + 110, y + 20, lw - 110, 20, "IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR", "");
  rect(c, M + lw, y, rw, 40);
  text(c, "NF-e", M + lw, y + 4, 10, { bold: true, w: rw, align: "c" });
  text(c, `Nº ${nf(d.number)}`, M + lw, y + 17, 8, { bold: true, w: rw, align: "c" });
  text(c, `SÉRIE ${d.series.padStart(3, "0")}`, M + lw, y + 28, 8, { bold: true, w: rw, align: "c" });
  for (let x = M; x < M + CW; x += 6) c.page.drawLine({ start: { x, y: H - y - 45 }, end: { x: x + 3, y: H - y - 45 }, thickness: 0.5, color: GRAY });
  return y + 50;
}

async function render55(pdf: PDFDocument, f: PDFFont, b: PDFFont, d: Danfe) {
  const probe = { page: undefined as unknown as PDFPage, f, b };
  const heights = d.items.map((it) => itemHeight(probe, it));
  // layout pass: how many items fit on each page (first page also has the blocks and the dados adicionais)
  const firstBlocks = 50 + 112 + 44 + 9 + 66 + (d.bills.length || d.invoice ? 11 + 24 * Math.min(3, Math.ceil(Math.max(1, d.bills.length) / 6)) : 0) + 11 + 44 + 11 + 66 + 11;
  const firstAvail = H - M - FOOT - ADIC_H - 4 - (M + firstBlocks + 14);
  const nextAvail = H - M - FOOT - 4 - (M + 112 + 44 + 11 + 14);
  const pagesItems: number[][] = [[]];
  let left = firstAvail;
  heights.forEach((h, i) => {
    if (h > left && pagesItems[pagesItems.length - 1].length) { pagesItems.push([]); left = nextAvail; }
    pagesItems[pagesItems.length - 1].push(i); left -= h;
  });
  const pages = pagesItems.length;
  pagesItems.forEach((idx, p) => {
    const c: Ctx = { page: pdf.addPage([W, H]), f, b };
    stamp(c, d);
    let y = M;
    if (p === 0) y = canhoto(c, d, y);
    y = header55(c, d, y, p + 1, pages);
    if (p === 0) y = firstPageBlocks(c, d, y);
    section(c, y + 2, "DADOS DOS PRODUTOS / SERVIÇOS"); y += 11;
    const top = y;
    y = itemsHeader(c, y);
    for (const i of idx) { itemRow(c, d.items[i], y, heights[i]); y += heights[i]; }
    rect(c, M, top, CW, y - top);
    if (p === 0) additional(c, d, H - M - FOOT - ADIC_H);
    footer(c, p + 1, pages);
  });
}

/* ---------- NFC-e (modelo 65) ---------- */
const NFCE_COLS: [string, number, "l" | "r" | "c", (i: Item) => string][] = [
  ["CÓDIGO", 70, "l", (i) => i.code], ["DESCRIÇÃO", 247, "l", (i) => i.desc], ["QTDE", 55, "r", (i) => qty(i.qty)], ["UN", 30, "c", (i) => i.unit],
  ["VL. UNIT.", 80, "r", (i) => qty(i.unitPrice)], ["VL. TOTAL", 85, "r", (i) => money(i.total)],
];
async function render65(pdf: PDFDocument, f: PDFFont, b: PDFFont, d: Danfe) {
  const desc = NFCE_COLS[1][1] - 4;
  const heights = d.items.map((it) => wrap(f, it.desc, 7, desc).length * 8.5 + 4);
  const head = 96;
  const tail = 300; // totals, payments, consulta, consumidor, QR
  const pagesItems: number[][] = [[]];
  let left = H - 2 * M - FOOT - head - 16;
  heights.forEach((h, i) => {
    if (h > left && pagesItems[pagesItems.length - 1].length) { pagesItems.push([]); left = H - 2 * M - FOOT - head - 16; }
    pagesItems[pagesItems.length - 1].push(i); left -= h;
  });
  if (left < tail) pagesItems.push([]);
  const pages = pagesItems.length;
  pagesItems.forEach((idx, p) => {
    const c: Ctx = { page: pdf.addPage([W, H]), f, b };
    stamp(c, d);
    let y = M;
    rect(c, M, y, CW, head);
    text(c, d.issuer.name, M, y + 8, 11, { bold: true, w: CW, align: "c" });
    text(c, `${d.issuer.doc.length === 11 ? "CPF" : "CNPJ"} ${doc(d.issuer.doc)}${d.issuer.ie ? `   IE ${d.issuer.ie}` : ""}`, M, y + 23, 7.5, { w: CW, align: "c" });
    text(c, [d.issuer.street, d.issuer.district, `${d.issuer.city} - ${d.issuer.uf}`, d.issuer.cep && `CEP ${cep(d.issuer.cep)}`].filter(Boolean).join(" · "), M + 6, y + 34, 7, { w: CW - 12, align: "c" });
    c.page.drawLine({ start: { x: M, y: H - y - 46 }, end: { x: M + CW, y: H - y - 46 }, thickness: 0.5 });
    text(c, "DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica", M, y + 52, 8.5, { bold: true, w: CW, align: "c" });
    text(c, `NFC-e nº ${nf(d.number)}   Série ${d.series.padStart(3, "0")}   Emissão ${date(d.issuedAt)} ${time(d.issuedAt)}   Folha ${p + 1}/${pages}`, M, y + 66, 7.5, { w: CW, align: "c" });
    if (d.emissionType !== "1") text(c, "EMITIDA EM CONTINGÊNCIA", M, y + 79, 8, { bold: true, w: CW, align: "c" });
    else if (d.env === "2") text(c, "EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL", M, y + 79, 8, { bold: true, w: CW, align: "c" });
    y += head + 6;
    let x = M;
    for (const [label, w, align] of NFCE_COLS) { text(c, label, x + 2, y, 6.5, { bold: true, w: w - 4, align }); x += w; }
    y += 10;
    c.page.drawLine({ start: { x: M, y: H - y }, end: { x: M + CW, y: H - y }, thickness: 0.4 });
    y += 3;
    for (const i of idx) {
      x = M;
      for (const [, w, align, get] of NFCE_COLS) {
        if (get === NFCE_COLS[1][3]) wrap(f, d.items[i].desc, 7, w - 4).forEach((l, k) => text(c, l, x + 2, y + k * 8.5, 7));
        else text(c, get(d.items[i]), x + 2, y, 7, { w: w - 4, align });
        x += w;
      }
      y += heights[i];
    }
    if (p === pages - 1) nfceTail(c, d, y + 4);
    footer(c, p + 1, pages);
  });
}
function nfceTail(c: Ctx, d: Danfe, y: number) {
  const line = (yy: number) => c.page.drawLine({ start: { x: M, y: H - yy }, end: { x: M + CW, y: H - yy }, thickness: 0.4 });
  const kv = (k: string, v: string, yy: number, bold = false) => { text(c, k, M + 2, yy, 8, { bold }); text(c, v, M + CW - 202, yy, 8, { w: 200, align: "r", bold }); };
  line(y); y += 5;
  const t = d.totals;
  kv("Qtde. total de itens", String(d.items.length), y); y += 11;
  kv("Valor total R$", money(t.vProd), y); y += 11;
  if (Number(t.vDesc)) { kv("Descontos R$", money(t.vDesc), y); y += 11; }
  if (Number(t.vFrete) || Number(t.vOutro)) { kv("Acréscimos R$", money(String(Number(t.vFrete || 0) + Number(t.vOutro || 0) + Number(t.vSeg || 0))), y); y += 11; }
  kv("Valor a pagar R$", money(t.vNF), y, true); y += 14;
  kv("FORMA DE PAGAMENTO", "VALOR PAGO R$", y, true); y += 11;
  for (const p of d.payments) { kv(PAYMENT[p.kind] ?? `Código ${p.kind}`, money(p.value), y); y += 10; }
  if (Number(d.change)) { kv("Troco R$", money(d.change), y); y += 10; }
  if (t.vTotTrib) { y += 2; text(c, `Tributos totais incidentes (Lei Federal 12.741/2012): R$ ${money(t.vTotTrib)}`, M + 2, y, 7, { w: CW - 4 }); y += 10; }
  y += 3; line(y); y += 6;
  const qs = 132;
  const tx = M + qs + 14, tw = CW - qs - 14;
  if (d.qrCode) qr(c, d.qrCode, M, y - 6, qs);
  else text(c, "(QR Code não presente no XML)", M + 2, y + 50, 7, { w: qs, color: GRAY });
  let ty = y;
  const para = (s: string, size = 7.5, bold = false) => { for (const l of wrap(bold ? c.b : c.f, s, size, tw)) { text(c, l, tx, ty, size, { bold }); ty += size + 2.5; } ty += 2; };
  para("Consulte pela chave de acesso em", 7.5, true);
  para(d.urlKey || "portal da SEFAZ da UF do emitente");
  para(formatKey(d.key), 8, true);
  const r = d.recipient;
  para(r?.doc ? `CONSUMIDOR - ${r.doc.length === 11 ? "CPF" : r.doc.length === 14 ? "CNPJ" : "ID"} ${doc(r.doc)}${r.name ? ` - ${r.name}` : ""}` : "CONSUMIDOR NÃO IDENTIFICADO", 7.5, true);
  para(d.protocol ? `Protocolo de autorização: ${d.protocol.number}   Data de autorização: ${date(d.protocol.at)} ${time(d.protocol.at)}` : "Sem protocolo de autorização no XML");
  if (d.extraInfo) para(d.extraInfo.slice(0, 600), 6.5);
}

/** Builds the DANFE preview PDF. */
export async function renderDanfe(d: Danfe): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`DANFE ${d.model === "65" ? "NFC-e" : "NF-e"} ${d.number} (visualização auxiliar)`);
  pdf.setSubject(DISCLAIMER);
  pdf.setProducer("iloveyoupdf");
  pdf.setCreator("iloveyoupdf");
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const b = await pdf.embedFont(StandardFonts.HelveticaBold);
  if (d.model === "65") await render65(pdf, f, b, d);
  else await render55(pdf, f, b, d);
  return pdf.save();
}

/** File name for a note: DANFE-<key>.pdf */
export const danfeName = (d: Danfe) => `DANFE-${d.model === "65" ? "NFCe" : "NFe"}-${d.key}.pdf`;
