/**
 * Browser security headers for every response (next.config.ts). HSTS is not here: it only makes sense
 * over HTTPS, so the TLS proxy (infra/caddy) sends it.
 *
 * CSP: Next.js App Router injects inline scripts; nonces would force every page to render per request
 * (no static/ISR pages), so script-src keeps 'unsafe-inline' and relies on React escaping. Google's
 * origins are only for the Drive picker (apis.google.com script + docs.google.com iframe).
 */
const GOOGLE = {
  script: "https://apis.google.com https://www.gstatic.com",
  frame: "https://docs.google.com https://drive.google.com https://accounts.google.com https://content.googleapis.com",
  connect: "https://www.googleapis.com https://content.googleapis.com",
};

export function contentSecurityPolicy(dev = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""} ${GOOGLE.script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' blob: data: ${GOOGLE.connect}${dev ? " ws:" : ""}`,
    "worker-src 'self' blob:",
    `frame-src 'self' blob: ${GOOGLE.frame}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
  ].join("; ");
}

export function securityHeaders(dev = false): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(dev) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // camera: live scanner and "Escanear" pages (same origin only); nothing else is used
    { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ];
}
