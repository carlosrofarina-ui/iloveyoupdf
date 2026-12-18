/**
 * NF-e (modelo 55) / NFC-e (modelo 65) XML, layout 4.00 → plain model for the DANFE preview.
 * Pure: no network, no SEFAZ. The chave de acesso is checked by its DV and against the XML's own fields.
 */
import { all, child, find, parseXml, txt, XmlError, type XNode } from "./xml";
import { parseKey, UF } from "@/lib/invoice/nfe";

export type DanfeError = "xml" | "notNfe" | "version" | "model" | "key" | "keyMismatch" | "missing";
export type DanfeWarning = "noProtocol" | "homolog" | "notAuthorized" | "contingency";

export interface Party { doc: string; name: string; fantasy?: string; ie?: string; street: string; district: string; city: string; uf: string; cep: string; phone: string; email?: string }
export interface Item {
  n: string; code: string; desc: string; ncm: string; cst: string; cfop: string; unit: string;
  qty: string; unitPrice: string; total: string; discount: string; bcIcms: string; vIcms: string; pIcms: string; vIpi: string; pIpi: string;
}
export interface Danfe {
  key: string; model: "55" | "65"; series: string; number: string; natOp: string; direction: "0" | "1";
  issuedAt: string; exitAt: string; env: "1" | "2"; emissionType: string;
  issuer: Party & { iest?: string; im?: string; crt?: string };
  recipient?: Party;
  items: Item[];
  totals: Record<"vBC" | "vICMS" | "vBCST" | "vST" | "vProd" | "vFrete" | "vSeg" | "vDesc" | "vOutro" | "vIPI" | "vNF" | "vTotTrib" | "vPIS" | "vCOFINS" | "vFCP" | "vICMSDeson", string>;
  transport: { mode: string; doc: string; name: string; ie: string; address: string; city: string; uf: string; plate: string; plateUf: string; rntc: string;
    volumes: { qty: string; kind: string; brand: string; numbering: string; net: string; gross: string }[] };
  bills: { number: string; due: string; value: string }[];
  invoice?: { number: string; original: string; discount: string; net: string };
  payments: { kind: string; value: string; indPag: string }[];
  change: string;
  fiscoInfo: string; extraInfo: string;
  protocol?: { number: string; at: string; status: string; reason: string };
  qrCode?: string; urlKey?: string;
  warnings: DanfeWarning[];
}
export type DanfeResult = { ok: true; danfe: Danfe } | { ok: false; error: DanfeError };

const party = (n: XNode | undefined, addr: string): Party | undefined => {
  if (!n) return undefined;
  const e = child(n, addr);
  const street = [txt(e, "xLgr"), txt(e, "nro"), txt(e, "xCpl")].filter(Boolean).join(", ");
  return {
    doc: txt(n, "CNPJ") || txt(n, "CPF") || txt(n, "idEstrangeiro"), name: txt(n, "xNome"), fantasy: txt(n, "xFant") || undefined,
    ie: txt(n, "IE") || undefined, street, district: txt(e, "xBairro"), city: txt(e, "xMun"), uf: txt(e, "UF"), cep: txt(e, "CEP"),
    phone: txt(e, "fone"), email: txt(n, "email") || undefined,
  };
};

function item(det: XNode): Item {
  const p = child(det, "prod");
  const imp = child(det, "imposto");
  const icms = child(imp, "ICMS")?.children[0];
  const ipi = child(imp, "IPI/IPITrib");
  return {
    n: det.attrs.nItem ?? "", code: txt(p, "cProd"), desc: txt(p, "xProd"), ncm: txt(p, "NCM"),
    cst: icms ? txt(icms, "orig") + (txt(icms, "CST") || txt(icms, "CSOSN")) : "", cfop: txt(p, "CFOP"), unit: txt(p, "uCom"),
    qty: txt(p, "qCom"), unitPrice: txt(p, "vUnCom"), total: txt(p, "vProd"), discount: txt(p, "vDesc"),
    bcIcms: icms ? txt(icms, "vBC") : "", vIcms: icms ? txt(icms, "vICMS") : "", pIcms: icms ? txt(icms, "pICMS") : "",
    vIpi: txt(ipi, "vIPI"), pIpi: txt(ipi, "pIPI"),
  };
}

export function parseNfeXml(src: string): DanfeResult {
  let root: XNode;
  try { root = parseXml(src); } catch (e) { if (e instanceof XmlError) return { ok: false, error: "xml" }; throw e; }
  const nfe = root.name === "NFe" ? root : root.name === "nfeProc" ? child(root, "NFe") : undefined;
  const inf = nfe && child(nfe, "infNFe");
  if (!inf) return { ok: false, error: "notNfe" };
  if (inf.attrs.versao !== "4.00") return { ok: false, error: "version" };
  const ide = child(inf, "ide");
  const model = txt(ide, "mod");
  if (model !== "55" && model !== "65") return { ok: false, error: "model" };
  const parsed = parseKey((inf.attrs.Id ?? "").replace(/^NFe/, ""));
  if (!parsed.ok) return { ok: false, error: "key" };
  const k = parsed.nfe;
  const emit = child(inf, "emit");
  const emitDoc = txt(emit, "CNPJ") || txt(emit, "CPF");
  if (k.ufCode !== txt(ide, "cUF") || k.model !== model || k.series !== String(Number(txt(ide, "serie"))) || k.number !== String(Number(txt(ide, "nNF")))
    || k.issuerDoc !== emitDoc || k.emissionType !== txt(ide, "tpEmis") || (txt(ide, "cNF") && k.randomCode !== txt(ide, "cNF").padStart(8, "0"))) {
    return { ok: false, error: "keyMismatch" };
  }
  const dets = all(inf, "det");
  const issuer = party(emit, "enderEmit");
  if (!issuer?.name || !dets.length || !child(inf, "total/ICMSTot")) return { ok: false, error: "missing" };
  const tot = child(inf, "total/ICMSTot");
  const T = (n: string) => txt(tot, n);
  const tr = child(inf, "transp");
  const ta = child(tr, "transporta");
  const vei = child(tr, "veicTransp");
  const prot = root.name === "nfeProc" ? find(root, "infProt") : undefined;
  const env = (txt(ide, "tpAmb") || "1") as "1" | "2";
  const warnings: DanfeWarning[] = [];
  if (!prot) warnings.push("noProtocol");
  else if (!["100", "150"].includes(txt(prot, "cStat"))) warnings.push("notAuthorized");
  if (env === "2") warnings.push("homolog");
  if (k.emissionType !== "1") warnings.push("contingency");
  const fat = child(inf, "cobr/fat");
  const supl = child(nfe, "infNFeSupl");
  return {
    ok: true,
    danfe: {
      key: k.key, model, series: txt(ide, "serie"), number: txt(ide, "nNF"), natOp: txt(ide, "natOp"), direction: txt(ide, "tpNF") === "0" ? "0" : "1",
      issuedAt: txt(ide, "dhEmi") || txt(ide, "dEmi"), exitAt: txt(ide, "dhSaiEnt"), env, emissionType: k.emissionType,
      issuer: { ...issuer, iest: txt(emit, "IEST") || undefined, im: txt(emit, "IM") || undefined, crt: txt(emit, "CRT") || undefined },
      recipient: party(child(inf, "dest"), "enderDest"),
      items: dets.map(item),
      totals: Object.fromEntries(["vBC", "vICMS", "vBCST", "vST", "vProd", "vFrete", "vSeg", "vDesc", "vOutro", "vIPI", "vNF", "vTotTrib", "vPIS", "vCOFINS", "vFCP", "vICMSDeson"].map((n) => [n, T(n)])) as Danfe["totals"],
      transport: {
        mode: txt(tr, "modFrete"), doc: txt(ta, "CNPJ") || txt(ta, "CPF"), name: txt(ta, "xNome"), ie: txt(ta, "IE"), address: txt(ta, "xEnder"),
        city: txt(ta, "xMun"), uf: txt(ta, "UF"), plate: txt(vei, "placa"), plateUf: txt(vei, "UF"), rntc: txt(vei, "RNTC"),
        volumes: all(tr, "vol").map((v) => ({ qty: txt(v, "qVol"), kind: txt(v, "esp"), brand: txt(v, "marca"), numbering: txt(v, "nVol"), net: txt(v, "pesoL"), gross: txt(v, "pesoB") })),
      },
      bills: all(child(inf, "cobr"), "dup").map((d) => ({ number: txt(d, "nDup"), due: txt(d, "dVenc"), value: txt(d, "vDup") })),
      invoice: fat ? { number: txt(fat, "nFat"), original: txt(fat, "vOrig"), discount: txt(fat, "vDesc"), net: txt(fat, "vLiq") } : undefined,
      payments: all(child(inf, "pag"), "detPag").map((p) => ({ kind: txt(p, "tPag"), value: txt(p, "vPag"), indPag: txt(p, "indPag") })),
      change: txt(child(inf, "pag"), "vTroco"),
      fiscoInfo: txt(inf, "infAdic/infAdFisco"), extraInfo: txt(inf, "infAdic/infCpl"),
      protocol: prot ? { number: txt(prot, "nProt"), at: txt(prot, "dhRecbto"), status: txt(prot, "cStat"), reason: txt(prot, "xMotivo") } : undefined,
      qrCode: txt(supl, "qrCode") || undefined, urlKey: txt(supl, "urlChave") || undefined,
      warnings,
    },
  };
}

export const ufName = (code: string) => UF[code] ?? code;

/** tPag (Manual de Orientação do Contribuinte). */
export const PAYMENT: Record<string, string> = {
  "01": "Dinheiro", "02": "Cheque", "03": "Cartão de crédito", "04": "Cartão de débito", "05": "Crédito loja", "10": "Vale alimentação",
  "11": "Vale refeição", "12": "Vale presente", "13": "Vale combustível", "15": "Boleto bancário", "16": "Depósito bancário", "17": "PIX",
  "18": "Transferência / carteira digital", "19": "Fidelidade / cashback", "20": "PIX estático", "21": "Crédito em loja", "22": "Pagamento eletrônico não informado",
  "90": "Sem pagamento", "99": "Outros",
};
export const FREIGHT: Record<string, string> = {
  "0": "0 - Emitente (CIF)", "1": "1 - Destinatário (FOB)", "2": "2 - Terceiros", "3": "3 - Próprio remetente", "4": "4 - Próprio destinatário", "9": "9 - Sem frete",
};
