/**
 * NF-e / NFC-e: chave de acesso (44 positions) and the NFC-e QR Code. Pure and deterministic.
 * Supports the alphanumeric CNPJ (from July 2026): CNPJ characters count as ASCII − 48 in the DVs.
 */
import { sum11 } from "./boleto";

export const UF: Record<string, string> = {
  "11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI", "23": "CE",
  "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES", "33": "RJ", "35": "SP",
  "41": "PR", "42": "SC", "43": "RS", "50": "MS", "51": "MT", "52": "GO", "53": "DF",
};

/** Value of a key character in módulo 11: digits as themselves, letters as ASCII − 48 (A = 17). */
const val = (c: string) => c.charCodeAt(0) - 48;

function weighted11(s: string): number {
  if (/^\d+$/.test(s)) return sum11(s);
  let sum = 0;
  let w = 2;
  for (let i = s.length - 1; i >= 0; i--) {
    sum += val(s[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  return sum;
}

/** DV of the chave de acesso: 11 − (sum mod 11), 0 when the rest is 0 or 1. */
export function keyDv(first43: string): number {
  const r = weighted11(first43) % 11;
  return r < 2 ? 0 : 11 - r;
}

/** CNPJ check digits (numeric or alphanumeric). */
export function cnpjValid(cnpj: string): boolean {
  const c = cnpj.toUpperCase().replace(/[.\-/\s]/g, "");
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
  const dv = (s: string, start: number) => {
    let sum = 0;
    let w = start;
    for (const ch of s) { sum += val(ch) * w; w = w === 2 ? 9 : w - 1; }
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 12), 5);
  const d2 = dv(c.slice(0, 12) + d1, 6);
  return c.endsWith(`${d1}${d2}`);
}

export function cpfValid(cpf: string): boolean {
  const c = cpf.replace(/\D/g, "");
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Number(c[i]) * (n + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

export const formatCnpj = (c: string) => (c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c);
export const formatCpf = (c: string) => (c.length === 11 ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}` : c);
export const formatDoc = (c: string) => (c.length === 11 ? formatCpf(c) : formatCnpj(c));

export interface NfeKey {
  key: string;
  ufCode: string;
  uf?: string;
  /** YYYY-MM of issue. */
  yearMonth: string;
  /** Issuer CNPJ (or CPF, when the key's CNPJ field holds 000 + CPF). */
  issuerDoc: string;
  issuerIsCpf: boolean;
  model: "55" | "65" | string;
  series: string;
  number: string;
  emissionType: string;
  randomCode: string;
}

export type KeyError = "length" | "dv" | "format";
export type KeyResult = { ok: true; nfe: NfeKey } | { ok: false; error: KeyError };

/** Groups the 44 positions in blocks of four, as printed on the DANFE. */
export const formatKey = (k: string) => k.replace(/(.{4})/g, "$1 ").trim();

/** Normalises a typed/scanned key: drops spaces, dots and "NFe" prefix; keeps alphanumerics. */
export const cleanKey = (s: string) => s.toUpperCase().replace(/^NFE/, "").replace(/[^0-9A-Z]/g, "");

export function parseKey(input: string): KeyResult {
  const k = cleanKey(input);
  if (k.length !== 44) return { ok: false, error: "length" };
  // only the CNPJ positions (6..17 of the root) may hold letters
  if (!/^\d{6}[0-9A-Z]{12}\d{26}$/.test(k)) return { ok: false, error: "format" };
  if (keyDv(k.slice(0, 43)) !== Number(k[43])) return { ok: false, error: "dv" };
  const mm = Number(k.slice(4, 6));
  if (!UF[k.slice(0, 2)] || mm < 1 || mm > 12) return { ok: false, error: "format" };
  const doc = k.slice(6, 20);
  const isCpf = doc.startsWith("000") && !cnpjValid(doc) && cpfValid(doc.slice(3));
  return {
    ok: true,
    nfe: {
      key: k, ufCode: k.slice(0, 2), uf: UF[k.slice(0, 2)], yearMonth: `20${k.slice(2, 4)}-${k.slice(4, 6)}`,
      issuerDoc: isCpf ? doc.slice(3) : doc, issuerIsCpf: isCpf, model: k.slice(20, 22), series: String(Number(k.slice(22, 25))),
      number: String(Number(k.slice(25, 34))), emissionType: k[34], randomCode: k.slice(35, 43),
    },
  };
}

/** Builds a valid key from its parts (for tests and examples). */
export function makeKey(p: { uf: string; yymm: string; cnpj: string; model: string; series: number; number: number; tpEmis?: string; code?: string }): string {
  const root = p.uf + p.yymm + p.cnpj + p.model + String(p.series).padStart(3, "0") + String(p.number).padStart(9, "0") + (p.tpEmis ?? "1") + (p.code ?? "12345678").padStart(8, "0");
  return root + keyDv(root);
}

export interface NfceQr {
  key: string;
  version?: string;
  environment?: "1" | "2" | string;
  /** Day of the month of issue (offline QR v2/v3) or full date (v1). */
  issueDay?: string;
  issueDate?: string;
  totalCents?: number;
  recipientDoc?: string;
  url?: string;
}

const cents = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
};

/** Decodes v1's hex-encoded dhEmi ("2026-12-15T10:20:30-03:00" in hex). */
function hexText(h: string) {
  if (!/^[0-9a-f]+$/i.test(h) || h.length % 2) return h;
  let s = "";
  for (let i = 0; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
  return s;
}

/**
 * Reads an NFC-e QR Code payload: v1 (chNFe=…&vNF=…), v2/v3 ("p=chave|versão|ambiente|…").
 * Offline variants also carry the issue day and the total. Returns null when no valid key is found.
 */
export function parseNfceQr(raw: string): NfceQr | null {
  const text = raw.trim();
  let url: string | undefined;
  let params: URLSearchParams | null = null;
  try {
    const u = new URL(text);
    url = `${u.origin}${u.pathname}`;
    params = u.searchParams;
  } catch {
    if (text.includes("=")) params = new URLSearchParams(text.replace(/^\?/, ""));
  }
  const ch = params?.get("chNFe");
  if (ch) {
    const k = parseKey(ch);
    if (!k.ok) return null;
    const dh = params!.get("dhEmi");
    const issue = dh ? hexText(dh) : undefined;
    const vnf = params!.get("vNF");
    return {
      key: k.nfe.key, version: params!.get("nVersao") ?? undefined, environment: params!.get("tpAmb") ?? undefined,
      issueDate: issue && /^\d{4}-\d{2}-\d{2}/.test(issue) ? issue.slice(0, 10) : undefined,
      totalCents: vnf ? cents(vnf) : undefined, recipientDoc: params!.get("cDest") || undefined, url,
    };
  }
  const p = params?.get("p") ?? (text.includes("|") ? text : null);
  if (!p) return null;
  const parts = p.split("|");
  const k = parseKey(parts[0]);
  if (!k.ok) return null;
  const out: NfceQr = { key: k.nfe.key, version: parts[1], environment: parts[2], url };
  // offline v2: chave|2|amb|dia|vNF|digVal|idToken|hash — offline v3: chave|3|amb|dia|vNF|tpIdDest|idDest|assinatura
  if (parts.length >= 7 && /^\d{1,2}$/.test(parts[3] ?? "")) {
    out.issueDay = parts[3].padStart(2, "0");
    out.totalCents = cents(parts[4]);
    if (parts[1] === "3" && parts[6] && /^\d{11}$|^\d{14}$/.test(parts[6])) out.recipientDoc = parts[6];
  }
  return out;
}
