/** Tiny, safe Markdown → HTML for the preview (only what toMarkdown emits). All text is HTML-escaped. */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeUrl = (u: string) => (/^(https?:|mailto:)/i.test(u) ? u : null);

function inline(src: string): string {
  let out = "";
  const re = /\\([\\`*_[\]#>.+|-])|\[([^\]]*(?:\\\][^\]]*)*)\]\(([^)\s]+)\)|<(https?:\/\/[^>\s]+)>/g;
  let last = 0;
  for (const m of src.matchAll(re)) {
    out += esc(src.slice(last, m.index));
    if (m[1]) out += esc(m[1]);
    else if (m[3] !== undefined) {
      const url = safeUrl(m[3]);
      const label = inline(m[2]);
      out += url ? `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${label}</a>` : label;
    } else if (m[4]) out += `<a href="${esc(m[4])}" rel="noopener noreferrer" target="_blank">${esc(m[4])}</a>`;
    last = m.index! + m[0].length;
  }
  return out + esc(src.slice(last));
}

const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => inline(c.trim()));

export function renderMarkdown(md: string): string {
  const html: string[] = [];
  for (const block of md.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)) {
    const lines = block.split("\n");
    const h = /^(#{1,6}) (.*)$/.exec(block);
    if (h && lines.length === 1) html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    else if (lines.every((l) => /^- /.test(l))) html.push(`<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join("")}</ul>`);
    else if (lines.every((l) => /^\d+\. /.test(l))) {
      const start = parseInt(lines[0], 10);
      html.push(`<ol${start !== 1 ? ` start="${start}"` : ""}>${lines.map((l) => `<li>${inline(l.replace(/^\d+\. /, ""))}</li>`).join("")}</ol>`);
    } else if (lines.length >= 2 && lines.every((l) => l.startsWith("|")) && /^\|( ?-{3,} ?\|)+$/.test(lines[1].replace(/\s/g, ""))) {
      const [head, , ...body] = lines;
      html.push(`<table><thead><tr>${cells(head).map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${body
        .map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    } else html.push(`<p>${lines.map(inline).join("<br>")}</p>`);
  }
  return html.join("\n");
}
