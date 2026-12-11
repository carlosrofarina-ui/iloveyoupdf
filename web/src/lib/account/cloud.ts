import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/** Export of "Meus arquivos" to Google Drive / Dropbox. Each provider is on only when its OAuth app is in .env. */
export type CloudProvider = "gdrive" | "dropbox";

interface ProviderSpec {
  idEnv: string;
  secretEnv: string;
  authUrl: string;
  tokenUrl: string;
  scope: string;
  extraAuth: Record<string, string>;
  upload: (token: string, name: string, mime: string, bytes: Uint8Array) => Promise<Response>;
}

export const PROVIDERS: Record<CloudProvider, ProviderSpec> = {
  gdrive: {
    idEnv: "GDRIVE_CLIENT_ID",
    secretEnv: "GDRIVE_CLIENT_SECRET",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    // drive.file: only files this app creates
    scope: "https://www.googleapis.com/auth/drive.file",
    extraAuth: { access_type: "offline", prompt: "consent" },
    upload: (token, name, mime, bytes) => {
      const boundary = "ilyp" + crypto.randomUUID();
      const meta = JSON.stringify({ name });
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
        bytes as BlobPart,
        `\r\n--${boundary}--`,
      ]);
      return fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
        method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": `multipart/related; boundary=${boundary}` }, body,
      });
    },
  },
  dropbox: {
    idEnv: "DROPBOX_CLIENT_ID",
    secretEnv: "DROPBOX_CLIENT_SECRET",
    authUrl: "https://www.dropbox.com/oauth2/authorize",
    tokenUrl: "https://api.dropboxapi.com/oauth2/token",
    scope: "files.content.write",
    extraAuth: { token_access_type: "offline" },
    upload: (token, name, _mime, bytes) =>
      fetch("https://content.dropboxapi.com/2/files/upload", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/octet-stream",
          // Dropbox-API-Arg must be ASCII: escape everything else
          "dropbox-api-arg": JSON.stringify({ path: `/iloveyoupdf/${name}`, mode: "add", autorename: true }).replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")),
        },
        body: bytes as BodyInit,
      }),
  },
};

export const isProvider = (p: string): p is CloudProvider => p in PROVIDERS;
export const cloudEnabled = (p: CloudProvider, env: Record<string, string | undefined> = process.env) =>
  Boolean(env[PROVIDERS[p].idEnv] && env[PROVIDERS[p].secretEnv]);
export const enabledProviders = (env: Record<string, string | undefined> = process.env) =>
  (Object.keys(PROVIDERS) as CloudProvider[]).filter((p) => cloudEnabled(p, env));

const redirectUri = (origin: string, p: CloudProvider) => `${process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "") || origin}/api/cloud/${p}/callback`;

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

export async function connect(userId: string, p: CloudProvider, code: string, origin: string) {
  const t = await tokenRequest(p, { grant_type: "authorization_code", code, redirect_uri: redirectUri(origin, p) });
  const values = { userId, provider: p, accessToken: t.access_token, refreshToken: t.refresh_token ?? null, expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null };
  await db().insert(schema.cloudTokens).values(values).onConflictDoUpdate({ target: [schema.cloudTokens.userId, schema.cloudTokens.provider], set: values });
}

export async function connected(userId: string): Promise<CloudProvider[]> {
  const rows = await db().select({ provider: schema.cloudTokens.provider }).from(schema.cloudTokens).where(eq(schema.cloudTokens.userId, userId));
  return rows.map((r) => r.provider).filter(isProvider).filter((p) => cloudEnabled(p));
}

async function accessToken(userId: string, p: CloudProvider): Promise<string | null> {
  const [row] = await db().select().from(schema.cloudTokens).where(and(eq(schema.cloudTokens.userId, userId), eq(schema.cloudTokens.provider, p)));
  if (!row) return null;
  if (!row.expiresAt || row.expiresAt.getTime() > Date.now() + 60_000) return row.accessToken;
  if (!row.refreshToken) return null;
  const t = await tokenRequest(p, { grant_type: "refresh_token", refresh_token: row.refreshToken });
  await db().update(schema.cloudTokens).set({ accessToken: t.access_token, expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null })
    .where(and(eq(schema.cloudTokens.userId, userId), eq(schema.cloudTokens.provider, p)));
  return t.access_token;
}

export async function exportFile(userId: string, p: CloudProvider, file: { name: string; mime: string; bytes: Uint8Array }): Promise<"ok" | "not_connected" | "upstream"> {
  const token = await accessToken(userId, p).catch(() => null);
  if (!token) return "not_connected";
  const res = await PROVIDERS[p].upload(token, file.name, file.mime, file.bytes);
  return res.ok ? "ok" : "upstream";
}
