import { describe, it, expect } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { batches, translateTexts, TranslateError } from "@/lib/translate/libre";
import { translatePdf, pdfText } from "@/lib/translate/pdf";
import { toBlocks } from "@/lib/translate/blocks";
import { winAnsi } from "@/lib/translate/render";
import { handleTranslateText } from "@/lib/translate/routes";

export async function ptFixture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText("Relatório anual", { x: 60, y: 760, size: 24, font });
  page.drawText("O gato está dormindo na casa.", { x: 60, y: 700, size: 12, font });
  page.drawText("Obrigado pela sua visita.", { x: 60, y: 685, size: 12, font });
  page.drawText("Rodapé", { x: 60, y: 60, size: 9, font });
  return doc.save();
}

const dict: Record<string, string> = {
  "Relatório anual": "Annual report",
  "O gato está dormindo na casa. Obrigado pela sua visita.": "The cat is sleeping in the house. Thank you for your visit.",
  "Rodapé": "Footer",
};
const fakeLT = (calls: unknown[] = []): typeof fetch => (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body));
  calls.push(body);
  return Response.json({ translatedText: (body.q as string[]).map((q) => dict[q] ?? `[${q}]`) });
}) as unknown as typeof fetch;

describe("translate", () => {
  it("batches texts under the char limit, in order", () => {
    expect(batches(["aaa", "bbb", "cc", "d"], 6)).toEqual([["aaa", "bbb"], ["cc", "d"]]);
    expect(batches(["a-very-long-text"], 4)).toEqual([["a-very-long-text"]]);
  });

  it("keeps empty strings and order", async () => {
    const calls: unknown[] = [];
    expect(await translateTexts(["Rodapé", " ", "Relatório anual"], "pt", "en", fakeLT(calls))).toEqual(["Footer", " ", "Annual report"]);
    expect(calls).toHaveLength(1);
  });

  it("maps network failures to unavailable", async () => {
    const boom = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    await expect(translateTexts(["x"], "pt", "en", boom)).rejects.toBeInstanceOf(TranslateError);
  });

  it("groups lines into blocks", async () => {
    const { extractPages } = await import("@/lib/markdown/extract");
    const { serverPdfjs } = await import("@/lib/translate/pdf");
    const blocks = toBlocks(await extractPages(await serverPdfjs(), await ptFixture()));
    expect(blocks.map((b) => b.text)).toEqual(["Relatório anual", "O gato está dormindo na casa. Obrigado pela sua visita.", "Rodapé"]);
    expect(blocks[1].x).toBeCloseTo(60, 0);
  });

  it("writes the translation over the original pt PDF (pt→en)", async () => {
    const { pdf, blocks } = await translatePdf(await ptFixture(), "pt", "en", fakeLT());
    expect(blocks).toBe(3);
    const text = (await pdfText(pdf)).join("\n");
    expect(text).toContain("Annual report");
    expect(text).toContain("The cat is sleeping");
    expect(text).toContain("Footer");
  });

  it("replaces glyphs Helvetica cannot encode", () => {
    expect(winAnsi("“olá” — 漢")).toBe('"olá" - ?');
  });

  it("translate-text validates input", async () => {
    const req = (b: unknown) => new Request("http://x/api/translate-text", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    expect((await handleTranslateText(req({ text: "x", source: "pt", target: "fr" }), fakeLT())).status).toBe(400);
    expect((await handleTranslateText(req({ text: "", source: "pt", target: "en" }), fakeLT())).status).toBe(400);
    const ok = await handleTranslateText(req({ text: "Rodapé", source: "pt", target: "en" }), fakeLT());
    expect(await ok.json()).toEqual({ text: "Footer", source: "pt", target: "en" });
  });
});
