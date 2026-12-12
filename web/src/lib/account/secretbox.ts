import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";

/**
 * Encrypts secrets at rest (OAuth tokens) with AES-256-GCM.
 * The key is derived from AUTH_SECRET with HKDF, so no extra variable is needed;
 * rotating AUTH_SECRET makes old ciphertexts unreadable (users just reconnect).
 */
const PREFIX = "v1";

function key(purpose: string, secret = process.env.AUTH_SECRET): Buffer {
  if (!secret) throw new Error("AUTH_SECRET not set");
  return Buffer.from(hkdfSync("sha256", secret, "iloveyoupdf", `ilyp:${purpose}`, 32));
}

export function seal(plain: string, purpose = "cloud-tokens", secret?: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(purpose, secret), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [PREFIX, iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

/** Returns null when the value is not ours, was tampered with or the key changed. */
export function open(sealed: string, purpose = "cloud-tokens", secret?: string): string | null {
  const [v, iv, tag, ct] = sealed.split(".");
  if (v !== PREFIX || !iv || !tag || ct === undefined) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(purpose, secret), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
