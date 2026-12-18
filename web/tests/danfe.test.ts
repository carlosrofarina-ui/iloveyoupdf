import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { parseXml, XmlError } from "@/lib/danfe/xml";
import { parseNfeXml } from "@/lib/danfe/nfe-xml";
import { code128Values, code128Widths } from "@/lib/danfe/code128";
import { renderDanfe, safe, money, wrap, DISCLAIMER } from "@/lib/danfe/render";
import { makeKey } from "@/lib/invoice/nfe";
import { nfeXml, CNPJ } from "./danfe-fixtures";

describe("xml reader", () => {
  it("parses elements, attributes, entities, CDATA and drops prefixes", () => {
    const n = parseXml(`<?xml version="1.0"?><a:r x="1 &amp; 2"><b>caf&#233; &lt;3</b><c><![CDATA[p=1|2&x]]></c><d/></a:r>`);
    expect(n.name).toBe("r");
    expect(n.attrs.x).toBe("1 & 2");
    expect(n.children.map((c) => c.text)).toEqual(["café <3", "p=1|2&x", ""]);
  });
  it("refuses DOCTYPE, broken and unbalanced documents", () => {
    expect(() => parseXml(`<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>`)).toThrow(XmlError);
    expect(() => parseXml(`<a><b></a>`)).toThrow(XmlError);
    expect(() => parseXml(`<a>`)).toThrow(XmlError);
    expect(() => parseXml(`not xml`)).toThrow(XmlError);
  });
});

describe("code 128", () => {
  it("uses set C for an even run of digits, with the right check symbol", () => {
    // classic example: "1234" → start C(105), 12, 34, check (105 + 12 + 68) % 103 = 82, stop
    expect(code128Values("1234")).toEqual([105, 12, 34, 82, 106]);
    const key = makeKey({ uf: "35", yymm: "2611", cnpj: CNPJ, model: "55", series: 1, number: 1, code: "1" });
    const w = code128Widths(key);
    // start + 22 pairs + check = 24 symbols × 11 modules + stop 13
    expect(w.reduce((s, n) => s + n, 0)).toBe(24 * 11 + 13);
  });
  it("falls back to set B for letters (alphanumeric CNPJ)", () => {
    expect(code128Values("AB")[0]).toBe(104);
  });
});

describe("NF-e XML → model", () => {
  it("reads a synthetic authorised NF-e (nfeProc) with all blocks", () => {
    const r = parseNfeXml(nfeXml());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.danfe;
    expect(d.model).toBe("55");
    expect(d.number).toBe("1234");
    expect(d.issuer.name).toBe("Papelaria Exemplo Fictícia Ltda");
    expect(d.recipient?.doc).toBe("52998224725");
    expect(d.items).toHaveLength(2);
    expect(d.items[0].cst).toBe("000");
    expect(d.totals.vNF).toBe("6.00");
    expect(d.protocol?.number).toBe("135260000000001");
    expect(d.bills[0]).toEqual({ number: "001", due: "2026-12-05", value: "6.00" });
    expect(d.transport.volumes[0].gross).toBe("1.500");
    expect(d.warnings).toEqual(["homolog"]);
  });
  it("accepts a bare <NFe> but warns there is no authorisation protocol", () => {
    const r = parseNfeXml(nfeXml({ proc: false, env: "1" }));
    expect(r.ok && r.danfe.warnings).toEqual(["noProtocol"]);
  });
  it("reads the NFC-e QR Code and consulta URL", () => {
    const r = parseNfeXml(nfeXml({ model: "65" }));
    expect(r.ok && r.danfe.qrCode).toMatch(/^https:\/\/www\.homologacao\.nfce/);
    expect(r.ok && r.danfe.payments[0].kind).toBe("17");
  });
  it("rejects invalid files with a precise reason", () => {
    expect(parseNfeXml("<<<")).toEqual({ ok: false, error: "xml" });
    expect(parseNfeXml("<cteProc><CTe/></cteProc>")).toEqual({ ok: false, error: "notNfe" });
    expect(parseNfeXml(nfeXml({ version: "3.10" }))).toEqual({ ok: false, error: "version" });
    const good = makeKey({ uf: "35", yymm: "2611", cnpj: CNPJ, model: "55", series: 1, number: 1234, code: "00012345" });
    const badDv = good.slice(0, 43) + ((Number(good[43]) + 1) % 10);
    expect(parseNfeXml(nfeXml({ key: badDv }))).toEqual({ ok: false, error: "key" });
    // valid DV but for another number: the key does not belong to this XML
    expect(parseNfeXml(nfeXml({ key: makeKey({ uf: "35", yymm: "2611", cnpj: CNPJ, model: "55", series: 1, number: 999, code: "00012345" }) }))).toEqual({ ok: false, error: "keyMismatch" });
    expect(parseNfeXml(nfeXml({ items: 0 }))).toEqual({ ok: false, error: "missing" });
    expect(parseNfeXml(nfeXml().replace("<mod>55</mod>", "<mod>57</mod>"))).toEqual({ ok: false, error: "model" });
  });
});

describe("DANFE PDF", () => {
  const text = async (bytes: Uint8Array) => {
    const pdf = await PDFDocument.load(bytes);
    return pdf;
  };
  it("renders one A4 portrait page for a small NF-e, with title and disclaimer metadata", async () => {
    const r = parseNfeXml(nfeXml());
    if (!r.ok) throw new Error(r.error);
    const pdf = await text(await renderDanfe(r.danfe));
    expect(pdf.getPageCount()).toBe(1);
    const { width, height } = pdf.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
    expect(pdf.getSubject()).toBe(safe(DISCLAIMER));
    expect(pdf.getTitle()).toMatch(/DANFE NF-e 1234/);
  });
  it("paginates many items", async () => {
    const r = parseNfeXml(nfeXml({ items: 120, longDesc: true }));
    if (!r.ok) throw new Error(r.error);
    const pdf = await text(await renderDanfe(r.danfe));
    expect(pdf.getPageCount()).toBeGreaterThan(3);
  });
  it("renders the NFC-e with its QR Code, paginating too", async () => {
    for (const items of [3, 90]) {
      const r = parseNfeXml(nfeXml({ model: "65", items }));
      if (!r.ok) throw new Error(r.error);
      const pdf = await text(await renderDanfe(r.danfe));
      expect(pdf.getPageCount()).toBeGreaterThanOrEqual(items > 50 ? 2 : 1);
    }
  });
});

describe("text helpers", () => {
  it("keeps Portuguese accents and replaces what Helvetica cannot draw", () => {
    expect(safe("Ação – São Paulo")).toBe("Ação – São Paulo");
    expect(safe("Ő😀")).toBe("O?");
  });
  it("formats money in pt-BR", () => {
    expect(money("1234567.5")).toBe("1.234.567,50");
    expect(money("")).toBe("");
  });
  it("wraps long words", async () => {
    const pdf = await PDFDocument.create();
    const f = await pdf.embedFont("Helvetica");
    expect(wrap(f, "x".repeat(200), 6, 50).length).toBeGreaterThan(3);
  });
});
