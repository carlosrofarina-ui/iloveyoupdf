import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { toMarkdown, type PageText } from "@/lib/markdown/convert";
import { extractPages } from "@/lib/markdown/extract";
import { renderMarkdown } from "@/lib/markdown/render";
import doc from "./fixtures/markdown-items.json";

describe("PDF → Markdown", () => {
  it("converts the report fixture PDF (headings, list, link, table)", async () => {
    const pages = await extractPages(pdfjs as never, new Uint8Array(readFileSync("tests/fixtures/report.pdf")));
    expect(toMarkdown(pages)).toBe(readFileSync("tests/fixtures/report.md", "utf8"));
  });

  it("handles ordered lists, link annotations, hyphenation, paragraphs and escaping", () => {
    expect(toMarkdown(doc as PageText[])).toBe(readFileSync("tests/fixtures/markdown-items.md", "utf8"));
  });

  it("returns an empty document for PDFs without text", () => {
    expect(toMarkdown([{ items: [] }]).trim()).toBe("");
  });
});

describe("Markdown preview", () => {
  it("renders headings, lists, tables and links", () => {
    const html = renderMarkdown(readFileSync("tests/fixtures/report.md", "utf8"));
    expect(html).toContain("<h1>Relatorio Anual</h1>");
    expect(html).toContain("<h2>Introducao</h2>");
    expect(html).toContain("<ul><li>primeiro item</li><li>segundo item</li></ul>");
    expect(html).toContain('<a href="https://iloveyoupdf.org" rel="noopener noreferrer" target="_blank">https://iloveyoupdf.org</a>');
    expect(html).toContain("<thead><tr><th>Nome</th><th>Valor</th></tr></thead>");
    expect(html).toContain("<td>B</td><td>20</td>");
  });

  it("escapes HTML and drops unsafe links", () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)> [x](javascript:void) a \\* b');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).toBe("<p>&lt;img src=x onerror=alert(1)&gt; x a * b</p>");
  });

  it("keeps ordered list start numbers", () => {
    expect(renderMarkdown("3. c\n4. d")).toBe('<ol start="3"><li>c</li><li>d</li></ol>');
  });
});
