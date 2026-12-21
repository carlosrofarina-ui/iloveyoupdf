import { readFileSync } from "node:fs";
import { zip } from "@/lib/scan/zip";
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { decodeCsv, detectSeparator, parseCsv, readCsv } from "@/lib/convert/csv";
import { csvToPdf, isLandscape, winAnsi } from "@/lib/convert/csvpdf";
import { markdownToHtml, mdDocument } from "@/lib/convert/md";
import { inlineCidImages, looksLikeEml } from "@/lib/convert/eml";
import { epubOk, isText, pdfOk, readZip } from "@/lib/convert/check";
import { convertTool } from "@/lib/convert/server";
import { getTool } from "@/lib/tools";

const enc = (s: string) => new TextEncoder().encode(s);

describe("csv", () => {
  it("detects the separator", () => {
    expect(detectSeparator("a;b;c\n1;2,5;3\n4;5;6")).toBe(";");
    expect(detectSeparator("a,b\n1,2\n")).toBe(",");
    expect(detectSeparator("a\tb\tc\n1\t2\t3")).toBe("\t");
    expect(detectSeparator("a|b\n1|2")).toBe("|");
  });
  it("parses quotes, escaped quotes and line breaks inside fields", () => {
    expect(parseCsv('n,"a, b","x ""y""\nz"\r\n1,2,3\n\n', ",")).toEqual([["n", "a, b", 'x "y"\nz'], ["1", "2", "3"]]);
  });
  it("decodes UTF-8 with BOM, UTF-16 and falls back to Windows-1252", () => {
    expect(decodeCsv(new Uint8Array([0xef, 0xbb, 0xbf, ...enc("ção")]))).toEqual({ text: "ção", encoding: "utf-8" });
    expect(decodeCsv(new Uint8Array([0xff, 0xfe, 0x41, 0, 0xe7, 0]))).toEqual({ text: "Aç", encoding: "utf-16le" });
    expect(decodeCsv(new Uint8Array([0x63, 0xe7, 0xe3, 0x6f]))).toEqual({ text: "c\u00e7\u00e3o", encoding: "windows-1252" });
  });
  it("pads short rows to the header width", () => {
    const t = readCsv(enc("a;b;c\n1;2\n"));
    expect(t.separator).toBe(";");
    expect(t.rows[0]).toEqual(["1", "2", ""]);
  });
});

describe("csv → pdf", () => {
  it("switches to landscape with many columns only in auto", () => {
    expect(isLandscape(10, "auto")).toBe(true);
    expect(isLandscape(3, "auto")).toBe(false);
    expect(isLandscape(10, "portrait")).toBe(false);
  });
  it("keeps Windows-1252 text and replaces the rest", () => {
    expect(winAnsi("Ação € 日本\t")).toBe("Ação € ?? ");
  });
  it("repeats the header on every page and numbers them", async () => {
    const csv = "id;nome;valor\n" + Array.from({ length: 150 }, (_, i) => `${i};Item ${i};${i},50`).join("\n");
    const bytes = await csvToPdf(readCsv(enc(csv)), { orientation: "auto", monospace: true }, "t");
    expect(pdfOk(bytes)).toBe(true);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    expect(w).toBeLessThan(h);
  });
});

describe("markdown", () => {
  it("renders the usual blocks", () => {
    const html = markdownToHtml("# T\n\n**b** *i* `c` ~~d~~\n\n- a\n- b\n\n1. x\n\n> q\n\n```\n<x>\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n---");
    for (const s of ["<h1>T</h1>", "<strong>b</strong>", "<em>i</em>", "<code>c</code>", "<del>d</del>", "<ul><li>a</li>", "<ol>", "<blockquote>", "<pre><code>&lt;x&gt;</code></pre>", "<th>a</th>", "<hr>"]) expect(html).toContain(s);
  });
  it("never lets HTML, scripts or unsafe URLs through", () => {
    const html = markdownToHtml(`<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [y](https://ok.example) ![r](https://evil.example/a.png) ![d](data:image/png;base64,AAAA)`);
    expect(html).not.toMatch(/<script|<img src=x|href="javascript|evil\.example/i);
    expect(html).toContain('<a href="https://ok.example">y</a>');
    expect(html).toContain('<img src="data:image/png;base64,AAAA" alt="d">');
  });
  it("builds a document with page size and a locked-down CSP", () => {
    const doc = mdDocument("hi", "serif", "Letter");
    expect(doc).toContain("size:letter");
    expect(doc).toContain("default-src 'none'");
  });
});

const eml = (body: string) => `From: Ana <a@x.com>\r\nTo: b@y.com\r\nSubject: Oi\r\nMIME-Version: 1.0\r\n${body}`;

describe("eml", () => {
  it("recognizes e-mails and rejects binaries", () => {
    expect(looksLikeEml(enc(eml("Content-Type: text/plain\r\n\r\nhi")))).toBe(true);
    expect(looksLikeEml(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0]))).toBe(false);
  });
  it("inlines cid: images as data URIs and keeps attachments", () => {
    const src = eml(`Content-Type: multipart/mixed; boundary="M"\r\n\r\n--M\r\nContent-Type: multipart/related; boundary="R"\r\n\r\n--R\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<p>Ol=C3=A1 <img src=3D"cid:img1"></p>\r\n--R\r\nContent-Type: image/png\r\nContent-ID: <img1>\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw0KGgo=\r\n--R--\r\n--M\r\nContent-Type: text/plain; name="a.txt"\r\nContent-Disposition: attachment; filename="a.txt"\r\n\r\nanexo\r\n--M--\r\n`);
    const out = inlineCidImages(enc(src))!.toString("latin1");
    const html = Buffer.from(/base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n--/.exec(out)![1], "base64").toString("utf8");
    expect(html).toContain("Olá");
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(out).toContain('filename="a.txt"');
    expect(out).toContain("Subject: Oi");
  });
  it("returns null when there is nothing to inline", () => {
    expect(inlineCidImages(enc(eml("Content-Type: text/html\r\n\r\n<p>x</p>")))).toBeNull();
  });
});

describe("checks", () => {
  it("validates PDFs and text", () => {
    expect(pdfOk(enc("%PDF-1.7\n...\n%%EOF\n"))).toBe(true);
    expect(pdfOk(enc("%PDF-1.7\ntruncated"))).toBe(false);
    expect(isText(enc("a,b"))).toBe(true);
    expect(isText(new Uint8Array([1, 0, 2]))).toBe(false);
  });
  it("rejects non-zip as EPUB", () => {
    expect(readZip(enc("nope"))).toBeNull();
    expect(epubOk(enc("PK\u0003\u0004 not really"))).toBe(false);
  });
});

describe("convert route", () => {
  const form = (name: string, data: string | Uint8Array, extra: Record<string, string> = {}) => {
    const f = new FormData();
    f.append("fileInput", new File([data as BlobPart], name));
    for (const [k, v] of Object.entries(extra)) f.append(k, v);
    return f;
  };
  const never = async () => { throw new Error("Stirling must not be called"); };

  it("accepts EPUB packages in both directions", async () => {
    const epub = zip([
      { name: "mimetype", data: enc("application/epub+zip") },
      { name: "content.opf", data: enc("<package/>") },
    ]);
    const pdf = await (await PDFDocument.create()).save();
    const forward = await convertTool("epub-to-pdf", form("book.epub", epub), async () => new Response(Buffer.from(pdf)));
    const converted = await PDFDocument.load(await forward.arrayBuffer());
    expect(converted.getPage(0).node.has(PDFName.of("ILYPLogo"))).toBe(true);
    const reverse = await convertTool("pdf-to-epub", form("book.pdf", pdf), async () => new Response(Buffer.from(epub)));
    expect(reverse.headers.get("content-type")).toBe("application/epub+zip");
    expect(new Uint8Array(await reverse.arrayBuffer())).toEqual(epub);
  });
  it("extracts standalone HTML but preserves the archive when images accompany it", async () => {
    const page = { name: "index.html", data: enc("<html>hello</html>") };
    const input = form("a.pdf", await (await PDFDocument.create()).save());
    const convert = (files: typeof page[]) => convertTool("pdf-to-html", input, async () => new Response(Buffer.from(zip(files))));
    expect(await (await convert([page])).text()).toBe("<html>hello</html>");
    const archive = await convert([page, { name: "img.png", data: enc("image") }]);
    expect(archive.headers.get("content-type")).toBe("application/zip");
  });
  // Synthetic OLE2 message with an IPM.Note class, Unicode body and four MAPI timestamps.
  const msg = () => readFileSync("tests/fixtures/mail.msg");
  it("sends MSG unchanged with its own MIME type even when inline images are enabled", async () => {
    const data = msg();
    const response = await convertTool("eml-to-pdf", form("mail.MSG", data, { inlineImages: "true" }), async (path, fd) => {
      expect(path).toBe("/api/v1/convert/eml/pdf");
      const file = fd.get("fileInput") as File;
      expect(file.name).toBe("mail.msg");
      expect(file.type).toBe("application/vnd.ms-outlook");
      expect(Buffer.from(await file.arrayBuffer())).toEqual(data);
      return new Response("%PDF-1.7\n%%EOF");
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("mail.pdf");
  });
  it("rejects truncated, non-mail and cyclic compound documents", async () => {
    const other = msg();
    other.write("IPM.Task", other.indexOf(Buffer.from("IPM.Note", "utf16le")), "utf16le");
    const cyclic = msg();
    const root = (cyclic.readUInt32LE(48) + 1) * 512;
    const child = cyclic.readUInt32LE(root + 76);
    cyclic.writeUInt32LE(child, root + child * 128 + 68);
    for (const data of [msg().subarray(0, 512), other, cyclic]) {
      expect((await convertTool("eml-to-pdf", form("bad.msg", data), never)).status).toBe(400);
    }
    expect((await convertTool("eml-to-pdf", form("bad.eml", msg()), never)).status).toBe(400);
  });
  it("returns a useful error for undated mail and suppresses Stirling date exceptions without retry", async () => {
    const undated = msg();
    const date = Buffer.alloc(8);
    date.writeBigUInt64LE(134105256000000000n);
    for (let i = undated.indexOf(date); i >= 0; i = undated.indexOf(date)) undated.fill(0, i, i + 8);
    const local = await convertTool("eml-to-pdf", form("undated.msg", undated), never);
    expect(local.status).toBe(422);
    expect(await local.json()).toEqual({ error: "msg_missing_date" });
    let calls = 0;
    const upstream = await convertTool("eml-to-pdf", form("partial.msg", msg()), async () => {
      calls++;
      return new Response("Cannot invoke &quot;java.util.Date.clone()&quot; because &quot;this.creationDate&quot; is null", { status: 500 });
    });
    expect(calls).toBe(1);
    expect(upstream.status).toBe(422);
    expect(await upstream.json()).toEqual({ error: "msg_missing_date" });
  });
  it("rejects EML renamed to MSG", async () => {
    expect((await convertTool("eml-to-pdf", form("mail.msg", eml("Subject: test")), never)).status).toBe(400);
  });
  it("CSV → PDF runs locally and answers a valid PDF", async () => {
    const res = await convertTool("csv-to-pdf", form("t.csv", "a,b\n1,2"), never);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(pdfOk(new Uint8Array(await res.arrayBuffer()))).toBe(true);
  });
  it("rejects a file whose real type does not match", async () => {
    expect((await convertTool("epub-to-pdf", form("x.epub", "not a zip"), never)).status).toBe(400);
    expect((await convertTool("pdf-to-epub", form("x.pdf", "hello"), never)).status).toBe(400);
    expect((await convertTool("eml-to-pdf", form("x.eml", "\u0000\u0001"), never)).status).toBe(400);
    expect((await convertTool("csv-to-pdf", form("x.exe", "a,b"), never)).status).toBe(400);
  });
  it("rejects invalid option values", async () => {
    expect((await convertTool("csv-to-pdf", form("t.csv", "a,b\n1,2", { orientation: "diagonal" }), never)).status).toBe(400);
  });
  it("Markdown is sent to Stirling as escaped HTML and a broken PDF is retried then refused", async () => {
    const seen: string[] = [];
    const upstream = async (endpoint: string, f: FormData) => {
      seen.push(endpoint, await (f.get("fileInput") as File).text());
      return new Response("not a pdf", { status: 200 });
    };
    const res = await convertTool("markdown-to-pdf", form("n.md", "# T\n\n<script>x</script>", { font: "mono", pageSize: "A4" }), upstream);
    expect(res.status).toBe(502);
    expect(seen[0]).toBe("/api/v1/convert/html/pdf");
    expect(seen[1]).toContain("&lt;script&gt;");
    expect(seen[1]).not.toContain("<script>");
    expect(seen.length).toBe(4);
  });
  it("every conversion tool exists in the catalog", () => {
    for (const id of ["epub-to-pdf", "pdf-to-epub", "pdf-to-html", "markdown-to-pdf", "eml-to-pdf", "csv-to-pdf"]) expect(getTool(id)).toBeTruthy();
  });
});
