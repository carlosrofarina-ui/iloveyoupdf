import { describe, expect, it } from "vitest";
import { analyzePdf, finishSanitize, opensOk, removeHiddenAnnots, STIRLING_FIELD, CATEGORIES } from "@/lib/sanitize";
import { getTool } from "@/lib/tools";
import { buildUpstreamForm } from "@/lib/proxy";
import { dirtyPdf } from "./sanitize-fixture";
import { PDFDocument, PDFName } from "pdf-lib";

describe("sanitize: inventory", () => {
  it("finds JavaScript, attachments, links, metadata, XMP and hidden content", async () => {
    const r = await analyzePdf(await dirtyPdf());
    expect(r.pages).toBe(1);
    expect(r.counts.javascript).toBe(2);
    expect(r.counts.embeddedFiles).toBe(1);
    expect(r.samples.embeddedFiles).toEqual(["anexo.txt"]);
    expect(r.counts.links).toBe(1);
    expect(r.samples.links).toEqual(["https://example.com/rastreio"]);
    expect(r.samples.metadata).toEqual(expect.arrayContaining(["Title", "Author", "Keywords"]));
    expect(r.counts.xmp).toBe(1);
    expect(r.counts.hidden).toBe(2);
    expect(r.hiddenLayers).toBe(1);
  });
  it("reports nothing on a clean PDF", async () => {
    const pdf = await PDFDocument.create(); pdf.addPage();
    const r = await analyzePdf(await pdf.save({ updateFieldAppearances: false }));
    expect(r.counts.javascript + r.counts.embeddedFiles + r.counts.links + r.counts.xmp + r.counts.hidden).toBe(0);
  });
});

describe("sanitize: hidden annotations", () => {
  it("removes them (and the objects) and the PDF still opens", async () => {
    const { bytes, removed } = await removeHiddenAnnots(await dirtyPdf());
    expect(removed).toBe(1);
    expect(await opensOk(bytes)).toBe(true);
    const r = await analyzePdf(bytes);
    expect(r.counts.hidden).toBe(1); // the hidden layer remains (reported, not removable)
    expect(r.counts.links).toBe(1);
  });
  it("opensOk rejects non-PDFs", async () => {
    expect(await opensOk(new TextEncoder().encode("<html>"))).toBe(false);
  });
});

describe("sanitize: orphans", () => {
  it("an attachment Stirling leaves behind (/AF) is removed, and its bytes leave the file", async () => {
    const pdf = await PDFDocument.load(await dirtyPdf());
    pdf.catalog.delete(PDFName.of("Names")); // what Stirling 3.5.0 does: drops the name tree, keeps /AF and the objects
    const unlinked = await pdf.save({ useObjectStreams: false });
    expect(Buffer.from(unlinked).includes("anexo.txt")).toBe(true);
    expect((await analyzePdf(unlinked)).counts.embeddedFiles).toBe(1);
    const kept = await finishSanitize(unlinked, { embeddedFiles: false });
    expect((await analyzePdf(kept.bytes)).counts.embeddedFiles).toBe(1);
    const { bytes, dropped } = await finishSanitize(unlinked, { embeddedFiles: true });
    expect(dropped).toBeGreaterThan(0);
    expect(Buffer.from(bytes).includes("anexo.txt")).toBe(false);
    expect(await opensOk(bytes)).toBe(true);
    expect((await analyzePdf(bytes)).counts.links).toBe(1);
  });
});

describe("sanitize: proxy form", () => {
  it("maps every option to Stirling's boolean field and refuses other values", () => {
    const tool = getTool("sanitize-pdf")!;
    expect(tool.endpoint).toBe("/api/v1/security/sanitize-pdf");
    const fd = new FormData();
    fd.append("fileInput", new File([new Uint8Array([37, 80, 68, 70])], "a.pdf", { type: "application/pdf" }));
    fd.append("removeJavaScript", "true"); fd.append("removeLinks", "false");
    const built = buildUpstreamForm("sanitize-pdf", fd);
    if ("error" in built) throw new Error(built.error);
    for (const c of CATEGORIES) if (STIRLING_FIELD[c]) expect(built.form.get(STIRLING_FIELD[c]!)).toMatch(/^(true|false)$/);
    expect(built.form.get("removeJavaScript")).toBe("true");
    expect(built.form.get("removeLinks")).toBe("false");
    expect(built.form.get("removeFonts")).toBe("false");
    fd.set("removeLinks", "maybe");
    expect(buildUpstreamForm("sanitize-pdf", fd)).toMatchObject({ error: "bad_request" });
  });
});

describe("sanitize: proxy finishes Stirling's output", () => {
  it("removes the /AF attachment Stirling leaves and answers a PDF that opens", async () => {
    const { proxyTool } = await import("@/lib/proxy");
    const pdf = await PDFDocument.load(await dirtyPdf());
    pdf.catalog.delete(PDFName.of("Names"));
    const stirlingOut = await pdf.save({ useObjectStreams: false });
    const fd = new FormData();
    fd.append("fileInput", new File([await dirtyPdf() as BlobPart], "a.pdf", { type: "application/pdf" }));
    fd.append("removeEmbeddedFiles", "true");
    const fake = (async () => new Response(stirlingOut as BodyInit, { status: 200 })) as unknown as typeof fetch;
    const res = await proxyTool("sanitize-pdf", new Request("http://x/api/tools/sanitize-pdf", { method: "POST", body: fd }), fake);
    expect(res.status).toBe(200);
    const out = new Uint8Array(await res.arrayBuffer());
    expect(await opensOk(out)).toBe(true);
    expect((await analyzePdf(out)).counts.embeddedFiles).toBe(0);
    const broken = (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    const bad = await proxyTool("sanitize-pdf", new Request("http://x/api/tools/sanitize-pdf", { method: "POST", body: fd }), broken);
    expect(bad.status).toBe(502);
  });
});
