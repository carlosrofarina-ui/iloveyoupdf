/**
 * Phone-side send queue for live scan: pages go out one at a time, in order. A network error or a
 * 5xx/429 keeps the page at the head of the queue and retries with backoff (same `X-Page-Key`, so
 * the server never stores it twice); a 4xx that can't succeed marks it failed and moves on, except
 * 403/404 (session over), which stops everything.
 */
export type ItemState = "queued" | "sending" | "sent" | "failed";
export interface QueueItem { key: string; blob: Blob; state: ItemState; error?: string }
export type Fatal = "ended" | null;

type Fetch = (url: string, init: RequestInit) => Promise<{ status: number; ok: boolean }>;
export interface QueueOpts {
  url: string; // /api/live/{code}/pages
  secret: string;
  fetch?: Fetch;
  sleep?: (ms: number) => Promise<void>;
  onChange?: (items: QueueItem[], fatal: Fatal, retrying: boolean) => void;
  backoff?: (attempt: number) => number;
}

export const backoff = (attempt: number) => Math.min(15_000, 1000 * 2 ** Math.min(attempt, 4));

export class LiveQueue {
  items: QueueItem[] = [];
  fatal: Fatal = null;
  retrying = false;
  private running = false;
  private wake: (() => void) | null = null;
  constructor(private o: QueueOpts) {}

  add(blob: Blob, key = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`) {
    this.items.push({ key, blob, state: "queued" });
    this.changed();
    void this.run();
    return key;
  }

  /** Counts for "enviando 2/3": sent so far and total in this batch (resets when the queue drains). */
  progress() {
    const pending = this.items.filter((i) => i.state === "queued" || i.state === "sending").length;
    const sent = this.items.filter((i) => i.state === "sent").length;
    return { pending, sent, total: this.items.filter((i) => i.state !== "failed").length };
  }

  /** Retry now (e.g. the browser reported it is back online). */
  nudge() { this.wake?.(); }

  private changed() { this.o.onChange?.([...this.items], this.fatal, this.retrying); }

  async run() {
    if (this.running) return;
    this.running = true;
    const doFetch: Fetch = this.o.fetch ?? ((u, i) => fetch(u, i));
    const sleep = this.o.sleep ?? ((ms) => new Promise<void>((r) => { const t = setTimeout(r, ms); this.wake = () => { clearTimeout(t); r(); }; }));
    try {
      let attempt = 0;
      for (;;) {
        if (this.fatal) return;
        const item = this.items.find((i) => i.state === "queued" || i.state === "sending");
        if (!item) return;
        item.state = "sending";
        this.changed();
        let status = 0;
        try {
          status = (await doFetch(this.o.url, {
            method: "POST",
            body: item.blob,
            headers: { "Content-Type": item.blob.type || "image/jpeg", "X-Live-Secret": this.o.secret, "X-Page-Key": item.key },
          })).status;
        } catch { status = 0; }
        if (status === 200 || status === 201) { item.state = "sent"; attempt = 0; this.retrying = false; this.changed(); continue; }
        if (status === 403 || status === 404) { this.fatal = "ended"; item.state = "failed"; item.error = "ended"; this.changed(); return; }
        if (status === 0 || status === 429 || status >= 500) {
          this.retrying = true;
          this.changed();
          await sleep((this.o.backoff ?? backoff)(attempt++));
          continue;
        }
        item.state = "failed";
        item.error = status === 413 ? "too_large" : status === 415 ? "bad_type" : status === 409 ? "full" : "failed";
        this.changed();
      }
    } finally {
      this.running = false;
      this.wake = null;
    }
  }
}
