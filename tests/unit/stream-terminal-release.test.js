// A stream's pending-request entry must be released on ANY terminal frame, not
// only at flush().
//
// flush() never runs when the client hangs up right after the answer ends — the
// reader is cancelled first. So a Claude `message_stop`, an OpenAI finish chunk,
// a Responses terminal event or a `[DONE]` sentinel left the connection
// "pending" until the 60 s timer cleared it.
//
// The release lives in finalizeStream(), the same idempotent tail the W2 tide
// (v0.9.48) gave usage and onStreamComplete, so it runs exactly once however the
// stream ends — and a truncated stream still holds its entry until flush.
//
// The instrument: a write resolves once the transform has consumed its chunk, so
// the pending calls are read AFTER the last write resolves and BEFORE the stream
// is closed — the only vantage that can tell a release made in transform() from
// one made in flush().
import { beforeEach, describe, expect, it, vi } from "vitest";

const pendingCalls = [];
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: (...args) => pendingCalls.push(args),
  appendRequestLog: vi.fn().mockResolvedValue(undefined),
}));

import { createSSEStream } from "../../open-sse/utils/stream.js";

const encoder = new TextEncoder();

const claudeLine = (obj) => `data: ${JSON.stringify(obj)}\n\n`;

const CLAUDE_STREAM = [
  claudeLine({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } }),
  claudeLine({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } }),
  claudeLine({ type: "message_stop" }),
];

// The wire dies mid-turn: content, then nothing. No terminal frame arrives.
const CLAUDE_TRUNCATED = [
  claudeLine({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } }),
];

const OPENAI_FINISH = [
  `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: null }] })}\n\n`,
  `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } })}\n\n`,
];

// Feeds every frame, then reads the pending releases — before any close — and
// again after the stream ends (flush: a clean close; abort: the client hung up).
async function feed(options, frames, end = "flush") {
  const stream = createSSEStream({ model: "m", provider: "p", connectionId: "c1", ...options });
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const drain = (async () => {
    try {
      for (;;) {
        const { done } = await reader.read();
        if (done) return;
      }
    } catch {
      // writer.abort() rejects the readable — the client hung up. That is the
      // state under test, not a fault.
    }
  })();
  for (const frame of frames) await writer.write(encoder.encode(frame));
  const beforeClose = pendingCalls.filter((c) => c[3] === false).length;
  if (end === "flush") await writer.close();
  else await writer.abort();
  await drain;
  return { beforeClose, after: pendingCalls.filter((c) => c[3] === false).length };
}

const CLAUDE_TO_OPENAI = { targetFormat: "claude", sourceFormat: "openai" };

describe("pending release on terminal frames", () => {
  beforeEach(() => { pendingCalls.length = 0; });

  it("releases when a Claude message_stop is forwarded — before flush", async () => {
    const r = await feed(CLAUDE_TO_OPENAI, CLAUDE_STREAM, "abort");
    expect(r.beforeClose).toBe(1);
    expect(r.after).toBe(1);
  });

  it("keeps a truncated Claude stream pending until flush", async () => {
    const r = await feed(CLAUDE_TO_OPENAI, CLAUDE_TRUNCATED, "abort");
    expect(r.beforeClose).toBe(0);
    expect(r.after).toBe(0);
  });

  it("releases when an OpenAI finish chunk is forwarded — before flush", async () => {
    const r = await feed({ targetFormat: "openai", sourceFormat: "claude" }, OPENAI_FINISH, "abort");
    expect(r.after).toBe(1);
  });

  it("releases when a passthrough finish chunk is forwarded — before flush", async () => {
    const r = await feed({ mode: "passthrough", targetFormat: "openai", sourceFormat: "openai" }, OPENAI_FINISH, "flush");
    expect(r.beforeClose).toBe(1);
  });

  it("releases when a [DONE] sentinel is seen — before flush", async () => {
    const r = await feed(CLAUDE_TO_OPENAI, [...CLAUDE_STREAM.slice(0, 1), "data: [DONE]\n\n"], "abort");
    expect(r.beforeClose).toBe(1);
  });

  it("releases EXACTLY ONCE when a terminal frame is followed by a clean flush", async () => {
    const r = await feed(CLAUDE_TO_OPENAI, CLAUDE_STREAM, "flush");
    expect(r.beforeClose).toBe(1);
    expect(r.after).toBe(1);
  });

  it("releases on a Responses terminal event — before flush", async () => {
    const frames = [
      `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: "Hi" })}\n\n`,
      `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { status: "completed", usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } } })}\n\n`,
    ];
    const r = await feed({ targetFormat: "openai-responses", sourceFormat: "openai-responses" }, frames, "abort");
    expect(r.beforeClose).toBe(1);
  });

  it("names the model, provider and connection it was asked to track", async () => {
    await feed(CLAUDE_TO_OPENAI, CLAUDE_STREAM, "abort");
    expect(pendingCalls.find((c) => c[3] === false)?.slice(0, 3)).toEqual(["m", "p", "c1"]);
  });
});
