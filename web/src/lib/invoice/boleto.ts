/**
 * Boletos (FEBRABAN): código de barras (44 dígitos, ITF 2 de 5) and linha digitável
 * (47 bancário / 48 arrecadação). Pure and deterministic: check digits, bank, value,
 * due date (fator de vencimento with the 22/02/2025 restart) and conversions.
 */

export const onlyDigits = (s: string) => s.replace(/\D/g, "");

/** Módulo 10: weights 2,1,2,1… from the right, products' digits summed. */
export function mod10(digits: string): number {
  let sum = 0;
  let w = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    let p = Number(digits[i]) * w;
    if (p > 9) p = Math.floor(p / 10) + (p % 10);
    sum += p;
    w = w === 2 ? 1 : 2;
  }
  return (10 - (sum % 10)) % 10;
}

/** Weighted sum with weights 2..9 cycling from the right (shared by módulo 11 variants). */
export function sum11(digits: string, maxWeight = 9): number {
  let sum = 0;
  let w = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    sum += Number(digits[i]) * w;
    w = w === maxWeight ? 2 : w + 1;
  }
  return sum;
}

/** DV geral of a bank boleto barcode: 11 - (sum mod 11); 0, 10 and 11 become 1. */
export function mod11Bank(digits: string): number {
  const dv = 11 - (sum11(digits) % 11);
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

/** Módulo 11 of arrecadação (convênios): rest 0 or 1 → 0, rest 10 → 1. */
export function mod11Collection(digits: string): number {
  const r = sum11(digits) % 11;
  return r === 0 || r === 1 ? 0 : 11 - r;
}

// ── Fator de vencimento ──
const DAY = 86_400_000;
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
/** Fator 1000 of the first cycle = 03/07/2000 (base 07/10/1997). */
const BASE_1997 = utc(1997, 10, 7);
/** After fator 9999 (21/02/2025) the count restarts at 1000 on 22/02/2025. */
const RESTART = utc(2025, 2, 22);

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * Due date (YYYY-MM-DD) for a fator. Each fator maps to two dates 9000 days apart (before and
 * after the 2025 restart): the one closer to `ref` (default: now) wins. 0 means "no due date".
 */
export function dueDateFromFactor(factor: number, ref: Date = new Date()): string | null {
  if (!Number.isInteger(factor) || factor < 1000 || factor > 9999) return null;
  const old = BASE_1997 + factor * DAY;
  const fresh = RESTART + (factor - 1000) * DAY;
  const r = ref.getTime();
  return iso(Math.abs(fresh - r) <= Math.abs(old - r) ? fresh : old);
}

/** Fator for a due date (YYYY-MM-DD): first cycle before 22/02/2025, second cycle from then on. */
export function factorFromDate(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const t = utc(Number(m[1]), Number(m[2]), Number(m[3]));
  const f = t >= RESTART ? 1000 + Math.round((t - RESTART) / DAY) : Math.round((t - BASE_1997) / DAY);
  return f >= 1000 && f <= 9999 ? f : null;
}

// ── Banks and segments ──
export const BANKS: Record<string, string> = {
  "001": "Banco do Brasil", "003": "Banco da Amazônia", "004": "Banco do Nordeste", "021": "Banestes", "033": "Santander",
  "037": "Banpará", "041": "Banrisul", "047": "Banese", "070": "BRB", "077": "Banco Inter", "085": "Ailos", "097": "Credisis",
  "104": "Caixa Econômica Federal", "133": "Cresol", "136": "Unicred", "197": "Stone", "208": "BTG Pactual", "212": "Banco Original",
  "237": "Bradesco", "246": "ABC Brasil", "260": "Nu Pagamentos", "290": "PagBank", "323": "Mercado Pago", "336": "C6 Bank",
  "341": "Itaú Unibanco", "380": "PicPay", "389": "Banco Mercantil", "403": "Cora", "422": "Safra", "623": "Banco Pan",
  "633": "Rendimento", "637": "Sofisa", "655": "Banco Votorantim", "707": "Daycoval", "741": "Banco Ribeirão Preto",
  "745": "Citibank", "748": "Sicredi", "756": "Sicoob",
};

export const SEGMENTS: Record<string, string> = {
  "1": "Prefeituras", "2": "Saneamento", "3": "Energia elétrica e gás", "4": "Telecomunicações",
  "5": "Órgãos governamentais", "6": "Carnês e assemelhados", "7": "Multas de trânsito", "9": "Uso exclusivo do banco",
};

export type BoletoKind = "bank" | "collection";

export interface Boleto {
  kind: BoletoKind;
  /** 44-digit barcode. */
  barcode: string;
  /** Linha digitável, digits only (47 or 48). */
  line: string;
  /** Linha digitável formatted as printed. */
  lineFormatted: string;
  bankCode?: string;
  bankName?: string;
  segment?: string;
  segmentName?: string;
  /** Value in cents, when the code carries a real value (0 = open value). */
  valueCents?: number;
  factor?: number;
  dueDate?: string | null;
  /** Campo livre (bank) or company/agreement id (collection). */
  freeField?: string;
  companyId?: string;
}

export type BoletoError = "length" | "dv" | "format";
export type BoletoResult = { ok: true; boleto: Boleto } | { ok: false; error: BoletoError };

// ── Bank boletos ──
function bankBarcodeValid(code: string) {
  return code.length === 44 && code[0] !== "8" && Number(code[4]) === mod11Bank(code.slice(0, 4) + code.slice(5));
}

export function bankLineFromBarcode(code: string): string {
  const free = code.slice(19);
  const f1 = code.slice(0, 4) + free.slice(0, 5);
  const f2 = free.slice(5, 15);
  const f3 = free.slice(15, 25);
  return f1 + mod10(f1) + f2 + mod10(f2) + f3 + mod10(f3) + code[4] + code.slice(5, 19);
}

export function bankBarcodeFromLine(line: string): string {
  return line.slice(0, 4) + line[32] + line.slice(33, 47) + line.slice(4, 9) + line.slice(10, 20) + line.slice(21, 31);
}

function formatBankLine(l: string) {
  return `${l.slice(0, 5)}.${l.slice(5, 10)} ${l.slice(10, 15)}.${l.slice(15, 21)} ${l.slice(21, 26)}.${l.slice(26, 32)} ${l[32]} ${l.slice(33)}`;
}

function bankBoleto(code: string, ref?: Date): Boleto {
  const factor = Number(code.slice(5, 9));
  const line = bankLineFromBarcode(code);
  const bankCode = code.slice(0, 3);
  return {
    kind: "bank", barcode: code, line, lineFormatted: formatBankLine(line), bankCode, bankName: BANKS[bankCode],
    valueCents: Number(code.slice(9, 19)), factor, dueDate: factor === 0 ? null : dueDateFromFactor(factor, ref), freeField: code.slice(19),
  };
}

// ── Arrecadação (convênios) ──
const collectionDv = (id: string) => (id === "6" || id === "7" ? mod10 : id === "8" || id === "9" ? mod11Collection : null);

function collectionBarcodeValid(code: string) {
  const dv = collectionDv(code[2]);
  return code.length === 44 && code[0] === "8" && !!dv && Number(code[3]) === dv(code.slice(0, 3) + code.slice(4));
}

export function collectionLineFromBarcode(code: string): string {
  const dv = collectionDv(code[2])!;
  let out = "";
  for (let i = 0; i < 4; i++) {
    const block = code.slice(i * 11, i * 11 + 11);
    out += block + dv(block);
  }
  return out;
}

export function collectionBarcodeFromLine(line: string): string {
  return [0, 1, 2, 3].map((i) => line.slice(i * 12, i * 12 + 11)).join("");
}

function collectionBoleto(code: string): Boleto {
  const line = collectionLineFromBarcode(code);
  const segment = code[1];
  // identifiers 6 and 8 carry the real value; 7 and 9 carry a reference amount (not money)
  const real = code[2] === "6" || code[2] === "8";
  return {
    kind: "collection", barcode: code, line,
    lineFormatted: [0, 1, 2, 3].map((i) => `${line.slice(i * 12, i * 12 + 11)}-${line[i * 12 + 11]}`).join(" "),
    segment, segmentName: SEGMENTS[segment], valueCents: real ? Number(code.slice(4, 15)) : undefined,
    companyId: segment === "6" ? code.slice(15, 23) : code.slice(15, 19), freeField: segment === "6" ? code.slice(23) : code.slice(19),
  };
}

/** Parses a barcode (44) or linha digitável (47/48) in any formatting; validates every check digit. */
export function parseBoleto(input: string, ref?: Date): BoletoResult {
  const d = onlyDigits(input);
  if (d.length === 44) {
    if (d[0] === "8") return collectionBarcodeValid(d) ? { ok: true, boleto: collectionBoleto(d) } : { ok: false, error: collectionDv(d[2]) ? "dv" : "format" };
    return bankBarcodeValid(d) ? { ok: true, boleto: bankBoleto(d, ref) } : { ok: false, error: "dv" };
  }
  if (d.length === 47) {
    if (d[0] === "8") return { ok: false, error: "format" };
    const fieldsOk = Number(d[9]) === mod10(d.slice(0, 9)) && Number(d[20]) === mod10(d.slice(10, 20)) && Number(d[31]) === mod10(d.slice(21, 31));
    const code = bankBarcodeFromLine(d);
    return fieldsOk && bankBarcodeValid(code) ? { ok: true, boleto: bankBoleto(code, ref) } : { ok: false, error: "dv" };
  }
  if (d.length === 48) {
    if (d[0] !== "8") return { ok: false, error: "format" };
    const dv = collectionDv(d[2]);
    if (!dv) return { ok: false, error: "format" };
    for (let i = 0; i < 4; i++) if (Number(d[i * 12 + 11]) !== dv(d.slice(i * 12, i * 12 + 11))) return { ok: false, error: "dv" };
    const code = collectionBarcodeFromLine(d);
    return collectionBarcodeValid(code) ? { ok: true, boleto: collectionBoleto(code) } : { ok: false, error: "dv" };
  }
  return { ok: false, error: "length" };
}

/** Builds a valid bank barcode from its parts (for tests and examples): fills the DV geral. */
export function makeBankBarcode(bank: string, factor: number, valueCents: number, free: string): string {
  const body = bank.padStart(3, "0") + "9" + String(factor).padStart(4, "0") + String(valueCents).padStart(10, "0") + free.padStart(25, "0");
  return body.slice(0, 4) + mod11Bank(body) + body.slice(4);
}

/** Builds a valid arrecadação barcode (identifier 6/7 → mod 10, 8/9 → mod 11). */
export function makeCollectionBarcode(segment: string, id: "6" | "7" | "8" | "9", valueCents: number, rest: string): string {
  const body = "8" + segment + id + String(valueCents).padStart(11, "0") + rest.padStart(29, "0").slice(0, 29);
  return body.slice(0, 3) + collectionDv(id)!(body) + body.slice(3);
}
