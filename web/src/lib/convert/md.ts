/**
 * Markdown → HTML for Markdown → PDF, safe by construction: every piece of source text is HTML-escaped,
 * raw HTML in the Markdown is shown as text, and only a fixed set of tags is emitted. Links keep only
 * http(s)/mailto; images only inline data:image (no remote fetches when the server renders the PDF).
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const safeHref = (u: string) => (/^(https?:\/\/|mailto:)/i.test(u) ? u : null);
const safeImg = (u: string) => (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(u) ? u.replace(/\s/g, "") : null);

export function inline(src: string): string {
  const keep: string[] = [];
  const hold = (html: string) => `\u0000${keep.push(html) - 1}\u0000`;
  let s = src.replace(/\u0000/g, "");
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, __, code: string) => hold(`<code>${esc(code.trim())}</code>`));
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, (_, c: string) => hold(esc(c)));
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt: string, url: string) => {
    const u = safeImg(url);
    return hold(u ? `<img src="${u}" alt="${esc(alt)}">` : esc(alt));
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) => {
    const u = safeHref(url);
    return hold(u ? `<a href="${esc(u)}">${inline(label)}</a>` : inline(label));
  });
  s = s.replace(/<(https?:\/\/[^>\s]+)>/g, (_, url: string) => hold(`<a href="${esc(url)}">${esc(url)}</a>`));
  s = esc(s)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/__(?=\S)([\s\S]*?\S)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?=\S)([^*]*?\S)\*/g, "$1<em>$2</em>")
    .replace(/(^|\W)_(?=\S)([^_]*?\S)_(?=\W|$)/g, "$1<em>$2</em>")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => keep[Number(i)]);
}

const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|\s*$/, "").split(/(?<!\\)\|/).map((c) => inline(c.trim()));
const isRule = (l: string) => /^ {0,3}([-*_])( *\1){2,} *$/.test(l);
const isTableSep = (l: string) => /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l);
const listItem = (l: string) => /^ {0,3}([-*+]|\d{1,9}[.)]) +(.*)$/.exec(l);

export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const fence = /^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)/.exec(l);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }
    const h = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (isRule(l)) { out.push("<hr>"); i++; continue; }
    if (/^ {0,3}>/.test(l)) {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim() && /^ {0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^ {0,3}> ?/, ""));
      out.push(`<blockquote>${markdownToHtml(body.join("\n"))}</blockquote>`);
      continue;
    }
    if (l.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l);
      i += 2;
      const body: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) body.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${body
        .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    const li = listItem(l);
    if (li) {
      const ordered = /\d/.test(li[1]);
      const items: string[] = [];
      const start = ordered ? parseInt(li[1], 10) : 1;
      while (i < lines.length) {
        const m = listItem(lines[i]);
        if (m && /\d/.test(m[1]) === ordered) { items.push(m[2]); i++; }
        else if (lines[i].trim() && /^ {2,}/.test(lines[i]) && items.length) { items[items.length - 1] += " " + lines[i].trim(); i++; }
        else break;
      }
      const task = (s: string) => {
        const t = /^\[([ xX])\] (.*)$/.exec(s);
        return t ? `${t[1] === " " ? "☐" : "☑"} ${inline(t[2])}` : inline(s);
      };
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ""}>${items.map((s) => `<li>${task(s)}</li>`).join("")}</${tag}>`);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^ {0,3}(#{1,6}\s|>|`{3}|~{3})/.test(lines[i]) && !isRule(lines[i]) && !(para.length && listItem(lines[i]))) {
      para.push(lines[i++].trim());
    }
    out.push(`<p>${para.map(inline).join("<br>")}</p>`);
  }
  return out.join("\n");
}

export const MD_FONTS = ["sans", "serif", "mono"] as const;
export const PAGE_SIZES = ["A4", "Letter"] as const;
export type MdFont = (typeof MD_FONTS)[number];
export type PageSize = (typeof PAGE_SIZES)[number];
const FONT: Record<MdFont, string> = {
  sans: "'Inter', 'Helvetica Neue', Arial, 'Liberation Sans', 'DejaVu Sans', sans-serif",
  serif: "Georgia, 'Times New Roman', 'Liberation Serif', 'DejaVu Serif', serif",
  mono: "'DejaVu Sans Mono', 'Liberation Mono', 'Courier New', monospace",
};

/** Light theme, brand accents. Shared by the live preview and the PDF so they look the same. */
export function mdCss(font: MdFont, size: PageSize): string {
  return `@page{size:${size === "Letter" ? "letter" : "A4"};margin:18mm 16mm}
html{background:#fff}
body{margin:0;color:#1B2539;font-family:${FONT[font]};font-size:11pt;line-height:1.55;overflow-wrap:break-word}
h1,h2,h3,h4,h5,h6{color:#1B2539;line-height:1.25;margin:1.2em 0 .5em}
h1{font-size:2em;border-bottom:3px solid #FF2D46;padding-bottom:.2em}h2{font-size:1.5em}h3{font-size:1.25em}
p,ul,ol,table,pre,blockquote{margin:0 0 .9em}
a{color:#D91F3A}
code{font-family:${FONT.mono};font-size:.9em;background:#FFF0F2;border-radius:4px;padding:.1em .3em}
pre{background:#F6F7F9;border:1px solid #E4E6EB;border-radius:8px;padding:.8em 1em;white-space:pre-wrap}
pre code{background:none;padding:0}
blockquote{border-inline-start:4px solid #FF2D46;margin-inline:0;padding:.2em 1em;color:#3A4558;background:#FFF7F8}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #D9DCE3;padding:.35em .6em;text-align:start;vertical-align:top}
th{background:#FFF0F2}
hr{border:0;border-top:2px solid #FF6B5B;margin:1.5em 0}
img{max-width:100%}`;
}

/** Full standalone document; the CSP keeps the renderer from loading anything outside the file. */
export function mdDocument(md: string, font: MdFont, size: PageSize, title = "Markdown"): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">`
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`
    + `<title>${esc(title)}</title><style>${mdCss(font, size)}</style></head><body dir="auto">${markdownToHtml(md)}</body></html>`;
}
