// SSE heartbeat comment frames for long streamed responses.
// A comment frame cannot be mistaken for a data event and is ignored by
// SSE parsers, so it never enters token accounting.
export const SSE_HEARTBEAT_FRAME = ": keep-alive\n\n";
export const SSE_HEARTBEAT_INTERVAL_MS = 15000;

export function withSseHeartbeat(body, intervalMs = SSE_HEARTBEAT_INTERVAL_MS) {
  if (!body || typeof body.getReader !== "function") return body;
  const reader = body.getReader();
  const encoder = new TextEncoder();
  const beat = encoder.encode(SSE_HEARTBEAT_FRAME);
  let timer = null;
  let closed = false;
  const stream = new ReadableStream({
    start(controller) {
      const emit = () => {
        if (closed) return;
        try { controller.enqueue(beat); } catch { closed = true; }
      };
      timer = setInterval(emit, intervalMs);
      if (timer.unref) timer.unref();
      const pump = async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) controller.enqueue(value);
          }
          closed = true;
          if (timer) clearInterval(timer);
          try { controller.close(); } catch { }
        } catch {
          closed = true;
          if (timer) clearInterval(timer);
          try { controller.error(new Error("stream error")); } catch { }
        }
      };
      void pump();
    },
    cancel() {
      closed = true;
      if (timer) clearInterval(timer);
      return reader.cancel().catch(() => { });
    },
  });
  return stream;
}
