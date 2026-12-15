import { hostAlive, subscribe, type LiveEvent } from "@/lib/live/store";
import { fail, hostOf } from "@/lib/live/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 15_000;

/**
 * Computer's live feed (Server-Sent Events, `?h=<host token>` since EventSource can't send headers).
 * Behind a proxy the stream must not be buffered or compressed: see infra/caddy (flush_interval -1,
 * no `encode` on this path). `X-Accel-Buffering: no` covers nginx-style proxies.
 */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const host = hostOf(req);
  const enc = new TextEncoder();
  let cleanup = () => {};
  let unsub: (() => void) | { error: "not_found" | "forbidden" | string } = { error: "not_found" };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const send = (chunk: string) => { if (open) try { controller.enqueue(enc.encode(chunk)); } catch { open = false; } };
      const close = () => { if (!open) return; open = false; cleanup(); try { controller.close(); } catch { /* already closed */ } };
      send("retry: 3000\n\n");
      unsub = subscribe(code, host, (e: LiveEvent) => {
        send(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
        if (e.type === "end") queueMicrotask(close);
      });
      if (typeof unsub !== "function") { open = false; controller.close(); return; }
      const beat = setInterval(() => {
        const exp = hostAlive(code, host);
        if (exp === null) return close();
        send(`: ping ${exp}\n\n`);
      }, HEARTBEAT_MS);
      const off = unsub;
      cleanup = () => { clearInterval(beat); off(); };
      req.signal.addEventListener("abort", close);
    },
    cancel() { cleanup(); },
  });

  // probe auth synchronously so an invalid session gets a proper status instead of an empty stream
  if (typeof unsub !== "function") return fail((unsub as { error: "not_found" | "forbidden" }).error);
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
