/**
 * Minimal MIME reading for EML → PDF (server side). Stirling renders and sanitizes the e-mail but shows
 * no "cid:" inline images, so when asked we rewrite the e-mail first: the HTML body gets its inline
 * images as data: URIs and the attachments are kept as they were.
 */

interface Part { headers: Map<string, string>; rawHeaders: string; body: string /* latin1 bytes */ }

const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

function splitPart(raw: string): Part {
  const m = /\r?\n\r?\n/.exec(raw);
  const rawHeaders = m ? raw.slice(0, m.index) : raw;
  const body = m ? raw.slice(m.index + m[0].length) : "";
  const headers = new Map<string, string>();
  for (const line of rawHeaders.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
  }
  return { headers, rawHeaders, body };
}

const param = (value: string | undefined, name: string) => {
  const m = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i").exec(value ?? "");
  return m ? (m[1] ?? m[2]) : undefined;
};
const mime = (p: Part) => (p.headers.get("content-type") ?? "text/plain").split(";")[0].trim().toLowerCase();

function children(p: Part): Part[] {
  const boundary = param(p.headers.get("content-type"), "boundary");
  if (!mime(p).startsWith("multipart/") || !boundary) return [];
  const chunks = p.body.split(new RegExp(`\\r?\\n?--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?[ \\t]*\\r?\\n?`));
  return chunks.slice(1).filter((c) => c.trim()).map(splitPart);
}

function flatten(p: Part, out: Part[] = []): Part[] {
  const kids = children(p);
  if (kids.length) for (const k of kids) flatten(k, out); else out.push(p);
  return out;
}

/** Decoded body bytes of a leaf part. */
function bytes(p: Part): Buffer {
  const cte = (p.headers.get("content-transfer-encoding") ?? "").toLowerCase();
  if (cte === "base64") return Buffer.from(p.body.replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
  if (cte === "quoted-printable") {
    const s = p.body.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    return Buffer.from(s, "latin1");
  }
  return Buffer.from(p.body, "latin1");
}

function text(p: Part): string {
  const cs = param(p.headers.get("content-type"), "charset") ?? "utf-8";
  try { return new TextDecoder(cs).decode(bytes(p)); } catch { return new TextDecoder("utf-8").decode(bytes(p)); }
}

/** A plausible RFC 822 message: no NUL bytes and a few known header lines at the top. */
export function looksLikeEml(buf: Uint8Array): boolean {
  const head = latin1(buf.subarray(0, 8192));
  if (head.includes("\u0000")) return false;
  const top = head.split(/\r?\n\r?\n/)[0];
  return (top.match(/^(from|to|subject|date|received|return-path|mime-version|message-id|content-type):/gim) ?? []).length >= 2;
}

/**
 * Returns the e-mail with its cid: images inlined in the HTML body, or null when there is nothing to inline
 * (no HTML body or no referenced inline image), in which case the original is sent as is.
 */
export function inlineCidImages(buf: Uint8Array): Buffer | null {
  const root = splitPart(latin1(buf));
  const leaves = flatten(root);
  const html = leaves.find((p) => mime(p) === "text/html" && !/attachment/i.test(p.headers.get("content-disposition") ?? ""));
  if (!html) return null;
  const images = new Map<string, Part>();
  for (const p of leaves) {
    const id = p.headers.get("content-id")?.replace(/^<|>$/g, "").trim();
    if (id && mime(p).startsWith("image/")) images.set(id.toLowerCase(), p);
  }
  const used = new Set<Part>();
  const body = text(html).replace(/cid:([^"'\s)>]+)/gi, (all, id: string) => {
    const img = images.get(decodeURIComponent(id).toLowerCase());
    if (!img) return all;
    used.add(img);
    return `data:${mime(img)};base64,${bytes(img).toString("base64")}`;
  });
  if (!used.size) return null;
  const boundary = `=_ilyp_${Math.random().toString(36).slice(2)}`;
  const keepHeader = (l: string) => !/^(content-|mime-version)/i.test(l);
  const top = root.rawHeaders.replace(/\r?\n(?=[ \t])/g, "\u0001").split(/\r?\n/).filter(keepHeader).map((l) => l.replace(/\u0001/g, "\r\n")).join("\r\n");
  const others = leaves.filter((p) => p !== html && !used.has(p) && !(mime(p) === "text/plain" && !p.headers.get("content-disposition")));
  const parts = [
    `Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(body, "utf-8").toString("base64").replace(/.{76}/g, "$&\r\n")}`,
    ...others.map((p) => `${p.rawHeaders}\r\n\r\n${p.body}`),
  ];
  const out = `${top}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`
    + parts.map((p) => `--${boundary}\r\n${p}\r\n`).join("") + `--${boundary}--\r\n`;
  return Buffer.from(out, "latin1");
}
