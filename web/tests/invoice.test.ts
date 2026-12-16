import { describe, it, expect } from "vitest";
import {
  parseBoleto, dueDateFromFactor, factorFromDate, makeBankBarcode, makeCollectionBarcode, mod10, mod11Bank,
  bankLineFromBarcode, bankBarcodeFromLine, collectionLineFromBarcode,
} from "@/lib/invoice/boleto";
import { parseKey, makeKey, cnpjValid, cpfValid, parseNfceQr, keyDv } from "@/lib/invoice/nfe";
import { parseDanfeText, findCodes, rowsFromEvidence, rowFromTyped, parseAmount, toSheet, COLUMNS } from "@/lib/invoice/model";
import { toCsv, toTsv, toXlsx, crc32 } from "@/lib/invoice/export";

// Every document below is synthetic: built from made-up parts, with check digits computed here.
const REF = new Date("2026-12-15T12:00:00Z");

describe("boleto check digits", () => {
  it("matches the FEBRABAN documentation sample (Banco do Brasil test boleto)", () => {
    const line = "00190500954014481606906809350314337370000000100";
    // read in 2008: fator 3737 is the first cycle (read today it would be 2032, the second cycle)
    const r = parseBoleto(line, new Date("2008-01-10"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.boleto.barcode).toBe("00193373700000001000500940144816060680935031");
    expect(r.boleto.bankName).toBe("Banco do Brasil");
    expect(r.boleto.valueCents).toBe(100);
    expect(r.boleto.factor).toBe(3737);
    expect(r.boleto.dueDate).toBe("2007-12-31");
    expect(r.boleto.lineFormatted).toBe("00190.50095 40144.816069 06809.350314 3 37370000000100");
  });

  it("mod 10 and mod 11 basics", () => {
    expect(mod10("001905009")).toBe(5);
    expect(mod11Bank("0019373700000001000500940144816060680935031")).toBe(3);
  });

  it("converts barcode ↔ linha digitável both ways", () => {
    const code = makeBankBarcode("341", factorFromDate("2026-12-20")!, 123456, "1090000012345678901234567");
    const line = bankLineFromBarcode(code);
    expect(line).toHaveLength(47);
    expect(bankBarcodeFromLine(line)).toBe(code);
    const a = parseBoleto(code, REF), b = parseBoleto(line, REF);
    expect(a.ok && b.ok && a.boleto.barcode === b.boleto.barcode).toBe(true);
  });

  it("rejects a wrong field DV, a wrong general DV and bad lengths", () => {
    const line = "00190500954014481606906809350314337370000000100";
    expect(parseBoleto(line.slice(0, 9) + "4" + line.slice(10))).toEqual({ ok: false, error: "dv" });
    expect(parseBoleto(line.slice(0, 32) + "4" + line.slice(33))).toEqual({ ok: false, error: "dv" });
    expect(parseBoleto("123")).toEqual({ ok: false, error: "length" });
    const code = makeBankBarcode("237", 1500, 999, "1");
    expect(parseBoleto(code.slice(0, 4) + ((Number(code[4]) + 1) % 10) + code.slice(5))).toEqual({ ok: false, error: "dv" });
  });
});

describe("fator de vencimento (restart on 22/02/2025)", () => {
  it("first cycle: 1000 = 03/07/2000 and 9999 = 21/02/2025", () => {
    expect(dueDateFromFactor(1000, new Date("2001-01-01"))).toBe("2000-07-03");
    expect(dueDateFromFactor(9999, new Date("2025-01-01"))).toBe("2025-02-21");
    expect(factorFromDate("2025-02-21")).toBe(9999);
  });
  it("second cycle: 22/02/2025 is fator 1000 again", () => {
    expect(factorFromDate("2025-02-22")).toBe(1000);
    expect(dueDateFromFactor(1000, REF)).toBe("2025-02-22");
    expect(factorFromDate("2026-12-15")).toBe(1000 + 661);
    expect(dueDateFromFactor(1661, REF)).toBe("2026-12-15");
  });
  it("picks the cycle closest to the reading date", () => {
    // fator 9800: 2024-08-06 in the first cycle, 2049 in the second → read in 2026, it's 2024
    expect(dueDateFromFactor(9800, REF)).toBe("2024-08-06");
    // the same fator read in 2049 is the second cycle
    expect(dueDateFromFactor(9800, new Date("2049-06-01"))).toBe("2049-03-28");
    expect(dueDateFromFactor(0)).toBeNull();
  });
  it("a boleto due after the restart decodes to its date", () => {
    const code = makeBankBarcode("104", factorFromDate("2025-03-10")!, 5000, "24");
    const r = parseBoleto(code, REF);
    expect(r.ok && r.boleto.dueDate).toBe("2025-03-10");
  });
});

describe("arrecadação (48 digits)", () => {
  it("mod 10 (identifier 6) with real value", () => {
    const code = makeCollectionBarcode("3", "6", 15790, "00010001234567890123456789");
    const line = collectionLineFromBarcode(code);
    expect(line).toHaveLength(48);
    const r = parseBoleto(line);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.boleto.kind).toBe("collection");
    expect(r.boleto.segmentName).toBe("Energia elétrica e gás");
    expect(r.boleto.valueCents).toBe(15790);
    expect(r.boleto.barcode).toBe(code);
  });
  it("mod 11 (identifier 8), and identifier 7 has no money value", () => {
    const c8 = makeCollectionBarcode("2", "8", 4210, "7");
    expect(parseBoleto(collectionLineFromBarcode(c8)).ok).toBe(true);
    const c7 = makeCollectionBarcode("5", "7", 300, "9");
    const r = parseBoleto(c7);
    expect(r.ok && r.boleto.valueCents).toBeUndefined();
  });
  it("rejects a wrong block DV", () => {
    const line = collectionLineFromBarcode(makeCollectionBarcode("4", "6", 100, "1"));
    const bad = line.slice(0, 11) + ((Number(line[11]) + 1) % 10) + line.slice(12);
    expect(parseBoleto(bad)).toEqual({ ok: false, error: "dv" });
  });
});

const CNPJ = "11222333000181"; // classic valid example CNPJ
describe("NF-e access key", () => {
  const key = makeKey({ uf: "35", yymm: "2611", cnpj: CNPJ, model: "55", series: 1, number: 4321, code: "87654321" });
  it("parses UF, month, issuer, model, series and number", () => {
    const r = parseKey(key.replace(/(.{4})/g, "$1 "));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.nfe).toMatchObject({ uf: "SP", yearMonth: "2026-11", issuerDoc: CNPJ, model: "55", series: "1", number: "4321", issuerIsCpf: false });
  });
  it("rejects a wrong DV and impossible fields", () => {
    expect(parseKey(key.slice(0, 43) + ((Number(key[43]) + 1) % 10))).toEqual({ ok: false, error: "dv" });
    const badUf = "99" + key.slice(2, 43);
    expect(parseKey(badUf + keyDv(badUf))).toEqual({ ok: false, error: "format" });
    expect(parseKey("1234")).toEqual({ ok: false, error: "length" });
  });
  it("supports the alphanumeric CNPJ", () => {
    expect(cnpjValid("12.ABC.345/01DE-35")).toBe(true);
    const k = makeKey({ uf: "33", yymm: "2612", cnpj: "12ABC34501DE35", model: "65", series: 2, number: 9 });
    const r = parseKey(k);
    expect(r.ok && r.nfe.issuerDoc).toBe("12ABC34501DE35");
  });
  it("issuer as CPF (000 + CPF)", () => {
    const k = makeKey({ uf: "31", yymm: "2610", cnpj: "000" + "52998224725", model: "55", series: 1, number: 1 });
    const r = parseKey(k);
    expect(r.ok && r.nfe.issuerIsCpf).toBe(true);
    expect(cpfValid("529.982.247-25")).toBe(true);
    expect(cpfValid("529.982.247-24")).toBe(false);
  });
});

describe("NFC-e QR Code", () => {
  const key = makeKey({ uf: "41", yymm: "2612", cnpj: CNPJ, model: "65", series: 3, number: 777 });
  it("online v2: key, version, environment", () => {
    const q = parseNfceQr(`https://www.fazenda.pr.gov.br/nfce/qrcode?p=${key}|2|1|1|ABCDEF0123456789`);
    expect(q).toMatchObject({ key, version: "2", environment: "1" });
    expect(q?.totalCents).toBeUndefined();
  });
  it("offline v2 carries day and total", () => {
    const q = parseNfceQr(`http://x.gov.br/nfce?p=${key}|2|1|14|58.90|6a6b|1|HASH`);
    expect(q).toMatchObject({ issueDay: "14", totalCents: 5890 });
  });
  it("v1 carries the date (hex), total and recipient", () => {
    const dh = Buffer.from("2026-12-14T10:00:00-03:00").toString("hex");
    const q = parseNfceQr(`https://nfce.x.gov.br/consulta?chNFe=${key}&nVersao=100&tpAmb=1&cDest=52998224725&dhEmi=${dh}&vNF=12.50&cIdToken=1&cHashQRCode=ff`);
    expect(q).toMatchObject({ issueDate: "2026-12-14", totalCents: 1250, recipientDoc: "52998224725" });
  });
  it("rejects a QR with an invalid key", () => {
    expect(parseNfceQr(`https://x/?p=${key.slice(0, 43)}0|2|1`)).toBeNull();
  });
});

// Synthetic DANFE text in the printed layout's order (pdf.js text layer)
const NFE_KEY = makeKey({ uf: "35", yymm: "2612", cnpj: CNPJ, model: "55", series: 1, number: 1234 });
const DANFE = `RECEBEMOS DE EMPRESA EXEMPLO DE TESTES LTDA OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO
NF-e Nº 000.001.234 Série 001
EMPRESA EXEMPLO DE TESTES LTDA
RUA DAS FLORES, 100 - CENTRO - SÃO PAULO - SP
DANFE DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRÔNICA
CHAVE DE ACESSO
${NFE_KEY.replace(/(.{4})/g, "$1 ")}
CNPJ 11.222.333/0001-81
DESTINATÁRIO / REMETENTE
NOME / RAZÃO SOCIAL CNPJ / CPF DATA DA EMISSÃO
CLIENTE FICTÍCIO 529.982.247-25 10/12/2026
CÁLCULO DO IMPOSTO
VALOR TOTAL DOS PRODUTOS 1.200,00
VALOR TOTAL DA NOTA
1.234,56`;

const NFCE_KEY = makeKey({ uf: "35", yymm: "2612", cnpj: CNPJ, model: "65", series: 5, number: 98 });
const NFCE = `MERCADINHO FICTÍCIO LTDA
CNPJ: 11.222.333/0001-81 Inscrição Estadual: 123
Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica
Qtde. total de itens 3
Valor total R$ 45,90
Valor a pagar R$ 45,90
Consulte pela Chave de Acesso em www.nfce.fazenda.sp.gov.br/consulta
${NFCE_KEY.replace(/(.{4})/g, "$1 ")}
CONSUMIDOR CPF: 529.982.247-25
NFC-e nº 98 Série 5 13/12/2026 18:40:00`;

describe("DANFE text rules", () => {
  it("amount parsing", () => {
    expect(parseAmount("R$ 1.234,56")).toBe(123456);
    expect(parseAmount("45,90")).toBe(4590);
    expect(parseAmount("sem valor")).toBeNull();
  });
  it("NF-e: issuer from the stub, recipient, total and issue date", () => {
    const t = parseDanfeText(DANFE, CNPJ);
    expect(t).toMatchObject({ issuer: "EMPRESA EXEMPLO DE TESTES LTDA", recipientDoc: "52998224725", totalCents: 123456, issueDate: "2026-12-10", number: "1234", series: "1", isNfce: false });
  });
  it("NFC-e: issuer above the CNPJ, consumer CPF, value to pay", () => {
    const t = parseDanfeText(NFCE, CNPJ);
    expect(t).toMatchObject({ issuer: "MERCADINHO FICTÍCIO LTDA", recipientDoc: "52998224725", totalCents: 4590, isNfce: true });
  });
  it("finds the key in the text and builds a row with sources and confidence", () => {
    expect(findCodes(DANFE).keys.map((k) => k.key)).toEqual([NFE_KEY]);
    const [row] = rowsFromEvidence({ codes: [], text: DANFE, textSource: "text" }, "nota.pdf");
    expect(row.docType).toBe("nfe");
    expect(row.cells.key).toMatchObject({ source: "text", confidence: "high" });
    expect(row.cells.total).toMatchObject({ value: "1234.56", source: "text", confidence: "medium" });
    expect(row.cells.date).toMatchObject({ value: "2026-12-10", confidence: "high" });
    expect(row.cells.issuerDoc?.value).toBe("11.222.333/0001-81");
  });
  it("a barcode read beats the text, and the QR gives a high-confidence total", () => {
    const qr = `https://www.nfce.fazenda.sp.gov.br/qrcode?p=${NFCE_KEY}|2|1|13|45.90|aa|1|HASH`;
    const [row] = rowsFromEvidence({ codes: [{ raw: qr, source: "qr" }], text: NFCE }, "cupom.jpg");
    expect(row.docType).toBe("nfce");
    expect(row.cells.total).toMatchObject({ value: "45.90", source: "qr", confidence: "high" });
    expect(row.cells.date?.value).toBe("2026-12-13");
    expect(row.cells.issuer).toMatchObject({ value: "MERCADINHO FICTÍCIO LTDA", source: "text" });
  });
  it("boleto text: linha digitável with punctuation, one row, no false matches inside it", () => {
    const code = makeBankBarcode("033", factorFromDate("2027-01-05")!, 25000, "9123456700000012345670101");
    const l = bankLineFromBarcode(code);
    const printed = `Santander | ${l.slice(0, 5)}.${l.slice(5, 10)} ${l.slice(10, 15)}.${l.slice(15, 21)} ${l.slice(21, 26)}.${l.slice(26, 32)} ${l[32]} ${l.slice(33)}\nVencimento 05/01/2027\n(=) Valor cobrado 250,00`;
    const rows = rowsFromEvidence({ codes: [], text: printed }, "boleto.pdf");
    expect(rows).toHaveLength(1);
    expect(rows[0].cells.dueDate).toMatchObject({ value: "2027-01-05", confidence: "high" });
    expect(rows[0].cells.total?.value).toBe("250.00");
    expect(rows[0].cells.bank?.value).toBe("033 Santander");
  });
  it("text without any valid code gives a low-confidence row to check", () => {
    const rows = rowsFromEvidence({ codes: [], text: "VALOR TOTAL DA NOTA 10,00\nDATA DA EMISSÃO 01/12/2026", textSource: "ocr" }, "foto.jpg");
    expect(rows[0]).toMatchObject({ docType: "unknown", valid: false });
    expect(rows[0].cells.total).toMatchObject({ value: "10.00", source: "ocr", confidence: "low" });
  });
  it("typed codes: valid ones become rows, invalid ones say why", () => {
    expect("error" in rowFromTyped("00190500954014481606906809350314337370000000100", "x")).toBe(false);
    expect(rowFromTyped("00190500954014481606906809350314337370000000101", "x")).toEqual({ error: "dv" });
    expect(rowFromTyped("12", "x")).toEqual({ error: "length" });
    const r = rowFromTyped(NFE_KEY, "x");
    expect("error" in r ? null : r.cells.number?.value).toBe("1234");
  });
});

describe("export", () => {
  const labels = Object.fromEntries([...COLUMNS, "origin"].map((c) => [c, c.toUpperCase()])) as Parameters<typeof toSheet>[1];
  const rows = rowsFromEvidence({ codes: [], text: DANFE }, "nota;1.pdf");
  const sheet = toSheet(rows, labels);
  it("sheet: number total and dd/mm/yyyy dates", () => {
    expect(sheet.rows[0][COLUMNS.indexOf("total")]).toBe(1234.56);
    expect(sheet.rows[0][COLUMNS.indexOf("date")]).toBe("10/12/2026");
  });
  it("CSV with BOM, ';', decimal comma and quoting", () => {
    const csv = toCsv({ header: ["a", "b", "c"], rows: [["x;y", 1234.5, "=SUM(A1)"]] });
    expect(csv).toBe('\uFEFFa;b;c\r\n"x;y";1234,5;"=SUM(A1)"\r\n');
    expect(toTsv(sheet).split("\n")).toHaveLength(2);
  });
  it("XLSX is a valid stored ZIP with the sheet inside", () => {
    const bytes = toXlsx(sheet);
    const dv = new DataView(bytes.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    // walk local headers, check every CRC, collect names
    const names: string[] = [];
    let p = 0;
    let sheetXml = "";
    while (dv.getUint32(p, true) === 0x04034b50) {
      const size = dv.getUint32(p + 18, true), nlen = dv.getUint16(p + 26, true);
      const name = new TextDecoder().decode(bytes.slice(p + 30, p + 30 + nlen));
      const data = bytes.slice(p + 30 + nlen, p + 30 + nlen + size);
      expect(crc32(data)).toBe(dv.getUint32(p + 14, true));
      names.push(name);
      if (name === "xl/worksheets/sheet1.xml") sheetXml = new TextDecoder().decode(data);
      p += 30 + nlen + size;
    }
    expect(names).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"]);
    expect(sheetXml).toContain("<v>1234.56</v>");
    expect(sheetXml).toContain("EMPRESA EXEMPLO DE TESTES LTDA");
    expect(sheetXml).toContain("nota;1.pdf");
    expect(dv.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
  });
});
