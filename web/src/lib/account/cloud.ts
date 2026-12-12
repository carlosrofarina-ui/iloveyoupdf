import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { open, seal } from "./secretbox";

/**
 * Google Drive / Dropbox: save results there and import files from there.
 * Each provider is on only when its OAuth app is in .env. Tokens are per user, encrypted at rest.
 */
export type CloudProvider = "gdrive" | "dropbox";
type Env = Record<string, string | undefined>;
export interface CloudFile { name: string; mime: string; bytes: Uint8Array }
export interface CloudEntry { id: string; name: string; folder: boolean; size?: number }

const asciiJson = (v: unknown) => JSON.stringify(v).replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const MIME: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", txt: "text/plain", md: "text/markdown", zip: "application/zip", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
export const mimeOf = (name: string) => MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

interface ProviderSpec {
  idEnv: string;
  secretEnv: string;
  authUrl: string;
  tokenUrl: string;
  scope: string;
  extraAuth: Record<string, string>;
  upload: (token: string, file: CloudFile) => Promise<Response>;
  download: (token: string, id: string) => Promise<Response>;
  revoke: (token: string) => Promise<unknown>;
}

export const PROVIDERS: Record<CloudProvider, ProviderSpec> = {
  gdrive: {
    idEnv: "GDRIVE_CLIENT_ID",
    secretEnv: "GDRIVE_CLIENT_SECRET",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    // drive.file: only files this app creates or the user picks in the Google Picker
    scope: "https://www.googleapis.com/auth/drive.file",
    extraAuth: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
    upload: (token, f) => {
      const boundary = "ilyp" + crypto.randomUUID();
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: f.name })}\r\n--${boundary}\r\nContent-Type: ${f.mime}\r\n\r\n`,
        f.bytes as BlobPart,
        `\r\n--${boundary}--`,
      ]);
      return fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name", {
        method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": `multipart/related; boundary=${boundary}` }, body,
      });
    },
    download: (token, id) => fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: `Bearer ${token}` } }),
    revoke: (token) => fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }),
  },
  dropbox: {
    idEnv: "DROPBOX_CLIENT_ID",
    secretEnv: "DROPBOX_CLIENT_SECRET",
    authUrl: "https://www.dropbox.com/oauth2/authorize",
    tokenUrl: "https://api.dropboxapi.com/oauth2/token",
    scope: "files.metadata.read files.content.read files.content.write",
    extraAuth: { token_access_type: "offline" },
    upload: (token, f) =>
      fetch("https://content.dropboxapi.com/2/files/upload", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/octet-stream",
          // Dropbox-API-Arg must be ASCII: escape everything else
          "dropbox-api-arg": asciiJson({ path: `/iloveyoupdf/${f.name.replace(/[\\/]/g, "_")}`, mode: "add", autorename: true }),
        },
        body: f.bytes as BodyInit,
      }),
    download: (token, id) =>
      fetch("https://content.dropboxapi.com/2/files/download", { method: "POST", headers: { authorization: `Bearer ${token}`, "dropbox-api-arg": asciiJson({ path: id }) } }),
    revoke: (token) => fetch("https://api.dropboxapi.com/2/auth/token/revoke", { method: "POST", headers: { authorization: `Bearer ${token}` } }),
  },
};

export const isProvider = (p: string): p is CloudProvider => Object.prototype.hasOwnProperty.call(PROVIDERS, p);
export const cloudEnabled = (p: CloudProvider, env: Env = process.env) => Boolean(env[PROVIDERS[p].idEnv] && env[PROVIDERS[p].secretEnv] && env.AUTH_SECRET);
export const enabledProviders = (env: Env = process.env) => (Object.keys(PROVIDERS) as CloudProvider[]).filter((p) => cloudEnabled(p, env));
/** Importing from Drive uses the Google Picker, which also needs an API key. */
export const drivePickerEnabled = (env: Env = process.env) => cloudEnabled("gdrive", env) && Boolean(env.GDRIVE_API_KEY);
/** The Picker's appId is the Cloud project number, which is the numeric prefix of the OAuth client id. */
export const driveAppId = (env: Env = process.env) => env.GDRIVE_CLIENT_ID?.match(/^(\d+)-/)?.[1] ?? "";

export const redirectUri = (origin: string, p: CloudProvider) => `${process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "").replace(/\/$/, "") || origin}/api/cloud/${p}/callback`;

export function authorizeUrl(p: CloudProvider, origin: string, state: string): string {
  const spec = PROVIDERS[p];
  const q = new URLSearchParams({ client_id: process.env[spec.idEnv]!, redirect_uri: redirectUri(origin, p), response_type: "code", scope: spec.scope, state, ...spec.extraAuth });
  return `${spec.authUrl}?${q}`;
}

async function tokenRequest(p: CloudProvider, params: Record<string, string>) {
  const spec = PROVIDERS[p];
  const res = await fetch(spec.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env[spec.idEnv]!, client_secret: process.env[spec.secretEnv]!, ...params }),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
}

const where = (userId: string, p: CloudProvider) => and(eq(schema.cloudTokens.userId, userId), eq(schema.cloudTokens.provider, p));
const expiry = (s?: number) => (s ? new Date(Date.now() + s * 1000) : null);

/** Exchanges the OAuth code and stores the tokens encrypted. */
export async function connect(userId: string, p: CloudProvider, code: string, origin: string) {
  const t = await tokenRequest(p, { grant_type: "authorization_code", code, redirect_uri: redirectUri(origin, p) });
  const values = { userId, provider: p, accessToken: seal(t.access_token), refreshToken: t.refresh_token ? seal(t.refresh_token) : null, expiresAt: expiry(t.expires_in) };
  await db().insert(schema.cloudTokens).values(values).onConflictDoUpdate({ target: [schema.cloudTokens.userId, schema.cloudTokens.provider], set: values });
}

export async function connected(userId: string): Promise<CloudProvider[]> {
  const rows = await db().select({ provider: schema.cloudTokens.provider }).from(schema.cloudTokens).where(eq(schema.cloudTokens.userId, userId));
  return rows.map((r) => r.provider).filter(isProvider).filter((p) => cloudEnabled(p));
}

/** A valid access token for the user (refreshed when about to expire), or null when not connected. */
export async function accessToken(userId: string, p: CloudProvider): Promise<string | null> {
  const [row] = await db().select().from(schema.cloudTokens).where(where(userId, p));
  if (!row) return null;
  const access = open(row.accessToken);
  if (access && (!row.expiresAt || row.expiresAt.getTime() > Date.now() + 60_000)) return access;
  const refresh = row.refreshToken ? open(row.refreshToken) : null;
  if (!refresh) return null;
  const t = await tokenRequest(p, { grant_type: "refresh_token", refresh_token: refresh });
  await db().update(schema.cloudTokens)
    .set({ accessToken: seal(t.access_token), expiresAt: expiry(t.expires_in), ...(t.refresh_token ? { refreshToken: seal(t.refresh_token) } : {}) })
    .where(where(userId, p));
  return t.access_token;
}

/** Forgets the tokens (and asks the provider to revoke them, best effort). */
export async function disconnect(userId: string, p: CloudProvider) {
  const [row] = await db().select().from(schema.cloudTokens).where(where(userId, p));
  if (!row) return;
  await db().delete(schema.cloudTokens).where(where(userId, p));
  const tok = (row.refreshToken && open(row.refreshToken)) || open(row.accessToken);
  if (tok) await PROVIDERS[p].revoke(tok).catch(() => {});
}

export type CloudResult = "ok" | "not_connected" | "upstream";

export async function uploadFile(userId: string, p: CloudProvider, file: CloudFile): Promise<CloudResult> {
  const token = await accessToken(userId, p).catch(() => null);
  if (!token) return "not_connected";
  const res = await PROVIDERS[p].upload(token, file);
  if (res.status === 401) return "not_connected";
  return res.ok ? "ok" : "upstream";
}
/** @deprecated name kept for the "Meus arquivos" export route */
export const exportFile = uploadFile;

/** Dropbox has no hosted picker under our scopes: we list folders for our own picker. */
export async function listDropbox(userId: string, path: string): Promise<CloudEntry[] | CloudResult> {
  const token = await accessToken(userId, "dropbox").catch(() => null);
  if (!token) return "not_connected";
  const res = await fetch("https://api.dropboxapi.com/2/files/list_folder", {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ path, limit: 500 }),
  });
  if (res.status === 401) return "not_connected";
  if (!res.ok) return "upstream";
  const data = (await res.json()) as { entries: { ".tag": string; name: string; path_lower: string; id: string; size?: number }[] };
  return data.entries
    .filter((e) => e[".tag"] === "folder" || e[".tag"] === "file")
    .map((e) => ({ id: e[".tag"] === "folder" ? e.path_lower : e.id, name: e.name, folder: e[".tag"] === "folder", size: e.size }))
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
}

/** Downloads one file the user picked (Drive file id, or Dropbox id/path), capped at `maxBytes`. */
export async function downloadFile(userId: string, p: CloudProvider, id: string, maxBytes: number): Promise<CloudFile | CloudResult | "too_large"> {
  const token = await accessToken(userId, p).catch(() => null);
  if (!token) return "not_connected";
  let name = "arquivo";
  if (p === "gdrive") {
    const meta = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=name,size,mimeType`, { headers: { authorization: `Bearer ${token}` } });
    if (meta.status === 401) return "not_connected";
    if (!meta.ok) return "upstream";
    const m = (await meta.json()) as { name: string; size?: string };
    if (Number(m.size ?? 0) > maxBytes) return "too_large";
    name = m.name;
  }
  const res = await PROVIDERS[p].download(token, id);
  if (res.status === 401) return "not_connected";
  if (!res.ok) return "upstream";
  if (p === "dropbox") {
    try { name = (JSON.parse(res.headers.get("dropbox-api-result") ?? "{}") as { name?: string }).name ?? name; } catch { /* keep default */ }
  }
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) return "too_large";
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > maxBytes) return "too_large";
  return { name, mime: mimeOf(name), bytes };
}

/** Where to return after connecting: only same-site paths, never an open redirect. */
export const safeNext = (n: string | null | undefined) => (n && /^\/(?![/\\])/.test(n) ? n.slice(0, 300) : "/files");
