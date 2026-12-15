/** Namespaces read only by server components (metadata, JSON-LD, footer): never shipped in the client payload. */
export const SERVER_ONLY = ["seo", "meta", "footer"] as const;

/** The messages handed to NextIntlClientProvider: everything except SERVER_ONLY, so each HTML page carries less inline JSON. */
export function clientMessages<T extends Record<string, unknown>>(all: T): Partial<T> {
  const out: Record<string, unknown> = { ...all };
  for (const ns of SERVER_ONLY) delete out[ns];
  return out as Partial<T>;
}
