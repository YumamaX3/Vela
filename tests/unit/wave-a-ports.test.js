// Wave A ports: uiAlias resolution, oauth postExchange fatal, empty-stream
// gate, response.incomplete mapping, Responses JSON idle timeout, MITM CA key
// permissions, and the Codex handshake hold plus tool-schema strip.
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/usageDb.js", () => ({
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
  appendRequestLog: vi.fn(async () => {}),
  trackPendingRequest: vi.fn(),
}));

const enc = new TextEncoder();
const dec = new TextDecoder();

function textStream(text) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(enc.encode(text));
      controller.close();
    },
  });
}

async function drainText(readable) {
  const reader = readable.getReader();
  let out = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
  }
  return out;
}

function scriptedStream(steps) {
  const state = { productive: false };
  const stream = new ReadableStream({
    async start(controller) {
      for (const step of steps) {
        if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs));
        if (step.productive) state.productive = true;
        controller.enqueue(enc.encode(step.text));
      }
      if (steps.at(-1)?.hang) return;
      controller.close();
    },
  });
  return { stream, isProductive: () => state.productive };
}

describe("A1 provider uiAlias resolution", () => {
  it("resolves a dashboard uiAlias token to its provider id", async () => {
    const { resolveProviderAlias } = await import("../../open-sse/services/model.js");
    expect(resolveProviderAlias("cc")).toBe("claude");
    expect(resolveProviderAlias("cx")).toBe("codex");
    expect(resolveProviderAlias("openai")).toBe("openai");
  });

  it("a provider id is never shadowed by another provider alias", async () => {
    const { resolveProviderAlias } = await import("../../open-sse/services/model.js");
    expect(resolveProviderAlias("claude")).toBe("claude");
  });
});

describe("A2 oauth postExchange fatal contract", () => {
  it("pollForToken returns exchange_failed fatal when postExchange throws", async () => {
    const mod = await import("../../src/lib/oauth/providers/index.js");
    const original = mod.PROVIDERS["github"];
    mod.PROVIDERS.github = {
      flowType: "device_code",
      config: {},
      pollToken: async () => ({ ok: true, data: { access_token: "tok" } }),
      postExchange: async () => { throw new Error("mint failed"); },
      mapTokens: () => ({}),
    };
    try {
      const result = await mod.pollForToken("github", "dc", null, null);
      expect(result.success).toBe(false);
      expect(result.error).toBe("exchange_failed");
      expect(result.fatal).toBe(true);
      expect(result.errorDescription).toContain("mint failed");
    } finally {
      mod.PROVIDERS.github = original;
    }
  });

  it("exchangeTokens tags a postExchange failure as fatal", async () => {
    const mod = await import("../../src/lib/oauth/providers/index.js");
    const original = mod.PROVIDERS.github;
    mod.PROVIDERS.github = {
      flowType: "authorization_code_pkce",
      config: {},
      exchangeToken: async () => ({ access_token: "tok" }),
      postExchange: async () => { throw new Error("boom"); },
      mapTokens: () => ({}),
    };
    try {
      await expect(mod.exchangeTokens("github", "code", null, null, null, {})).rejects.toMatchObject({ fatal: true });
    } finally {
      mod.PROVIDERS.github = original;
    }
  });
});

describe("A3 empty-stream gate", () => {
  it("carriesProductiveOutput counts reasoning as content and framing as not", async () => {
    const { carriesProductiveOutput } = await import("../../open-sse/utils/streamHelpers.js");
    expect(carriesProductiveOutput({ type: "message_start", message: { content: [] } })).toBe(false);
    expect(carriesProductiveOutput({ choices: [{ delta: { role: "assistant" } }] })).toBe(false);
    expect(carriesProductiveOutput({ choices: [{ delta: { content: "" } }] })).toBe(false);
    expect(carriesProductiveOutput({ choices: [{ delta: { reasoning_content: "thinking" } }] })).toBe(true);
    expect(carriesProductiveOutput({ delta: { type: "thinking_delta", thinking: "hmm" } })).toBe(true);
    expect(carriesProductiveOutput({ choices: [{ delta: { content: "Hi" } }] })).toBe(true);
    expect(carriesProductiveOutput({ choices: [{ delta: { tool_calls: [{ index: 0 }] } }] })).toBe(true);
    expect(carriesProductiveOutput(null)).toBe(false);
  });

  it("gate discards an empty stream and replays a productive one in order", async () => {
    const { __test__ } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    const { gateOnFirstProductiveOutput, EMPTY_STREAM_GATE_MAX_MS } = __test__;
    expect(EMPTY_STREAM_GATE_MAX_MS).toBeGreaterThanOrEqual(90_000);

    const empty = scriptedStream([
      { text: "event: message_start\ndata: {}\n\n" },
      { text: "data: [DONE]\n\n" },
    ]);
    const emptyGate = await gateOnFirstProductiveOutput(empty.stream, empty.isProductive, 5000);
    expect(emptyGate.deliver).toBe(false);
    expect(emptyGate.reason).toBe("empty-eof");

    const live = scriptedStream([
      { text: "event: message_start\ndata: {}\n\n" },
      { text: 'data: {"choices":[{"delta":{"reasoning_content":"t"}}]}\n\n', productive: true },
      { text: 'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n' },
    ]);
    const liveGate = await gateOnFirstProductiveOutput(live.stream, live.isProductive, 5000);
    expect(liveGate.deliver).toBe(true);
    expect(liveGate.reason).toBe("productive");
    const text = await drainText(liveGate.body);
    expect(text).toContain("message_start");
    expect(text).toContain("OK");
  });

  it("gate releases a slow-but-alive stream at the deadline", async () => {
    const { __test__ } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    const { gateOnFirstProductiveOutput } = __test__;
    const slow = scriptedStream([
      { text: "event: message_start\ndata: {}\n\n", hang: true },
    ]);
    const gate = await gateOnFirstProductiveOutput(slow.stream, slow.isProductive, 60);
    expect(gate.deliver).toBe(true);
    expect(gate.reason).toBe("deadline");
    await gate.body.cancel().catch(() => {});
  });

  it("handleStreamingResponse with no attempt keeps ungated behaviour", async () => {
    const { handleStreamingResponse } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
    const { createStreamController } = await import("../../open-sse/utils/streamHandler.js");
    const { initTranslators } = await import("../../open-sse/transformer/translator/index.js");
    const { FORMATS } = await import("../../open-sse/transformer/translator/formats.js");
    await initTranslators();
    const frames = 'data: {"id":"x","choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":null}]}\n\ndata: [DONE]\n\n';
    const result = await handleStreamingResponse({
      providerResponse: new Response(textStream(frames), { status: 200, headers: { "Content-Type": "text/event-stream" } }),
      provider: "openai", model: "m", sourceFormat: FORMATS.OPENAI, targetFormat: FORMATS.OPENAI,
      body: { model: "m", stream: true, messages: [{ role: "user", content: "hi" }] }, stream: true,
      requestStartTime: Date.now(), connectionId: "c", apiKey: "k",
      streamController: createStreamController({ log: { line: () => {}, errorLine: () => {}, warn: () => {} }, provider: "openai", model: "m" }),
      onStreamComplete: () => {}, streamDetailId: "t1",
    });
    expect(result.success).toBe(true);
    const text = await result.response.text();
    expect(text).toContain("OK");
  });
});

describe("A4 response.incomplete mapping", () => {
  it("converter records incomplete status and details", async () => {
    const { convertResponsesStreamToJson } = await import("../../open-sse/transformer/streamToJsonConverter.js");
    const body = [
      'event: response.created\ndata: {"type":"response.created","response":{"id":"resp_1","created_at":1}}\n\n',
      'event: response.incomplete\ndata: {"type":"response.incomplete","response":{"id":"resp_1","status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"usage":{"input_tokens":3,"output_tokens":4,"total_tokens":7}}}\n\n',
    ].join("");
    const out = await convertResponsesStreamToJson(textStream(body));
    expect(out.status).toBe("incomplete");
    expect(out.incomplete_details?.reason).toBe("max_output_tokens");
    expect(out.usage.input_tokens).toBe(3);
  });

  it("streaming translator maps incomplete reasons to finish_reasons", async () => {
    const { openaiResponsesToOpenAIResponse } = await import("../../open-sse/transformer/translator/response/openai-responses.js");
    const run = (reason) => {
      const state = {};
      openaiResponsesToOpenAIResponse({ type: "response.output_text.delta", delta: "x" }, state);
      return openaiResponsesToOpenAIResponse({
        type: "response.incomplete",
        response: { incomplete_details: { reason }, usage: { input_tokens: 1, output_tokens: 2 } },
      }, state);
    };
    expect(run("max_output_tokens")?.choices?.[0]?.finish_reason).toBe("length");
    expect(run("content_filter")?.choices?.[0]?.finish_reason).toBe("content_filter");
    expect(run("tool_call_arguments_incomplete")?.choices?.[0]?.finish_reason).toBe("tool_calls");
    expect(run("something_unknown")?.choices?.[0]?.finish_reason).toBe("length");
    expect(run(undefined)?.choices?.[0]?.finish_reason).toBe("length");
  });
});

describe("A5 Responses JSON idle timeout", () => {
  it("readResponsesJsonChunk rejects a stalled read with the typed error", async () => {
    const { readResponsesJsonChunk, ResponsesJsonIdleTimeoutError } = await import("../../open-sse/utils/responsesJsonIdleTimeout.js");
    const stuck = new ReadableStream({ start() {} });
    const reader = stuck.getReader();
    await expect(readResponsesJsonChunk(reader, 40)).rejects.toBeInstanceOf(ResponsesJsonIdleTimeoutError);
    await reader.cancel().catch(() => {});
  });

  it("runtime config default is 120s", async () => {
    const { RESPONSES_JSON_IDLE_TIMEOUT_MS } = await import("../../open-sse/config/runtimeConfig.js");
    expect(RESPONSES_JSON_IDLE_TIMEOUT_MS).toBeGreaterThanOrEqual(120 * 1000);
  });
});

describe("A6 MITM CA key permissions", () => {
  it("restrictPrivateKeyPermissions is best-effort and never throws", async () => {
    const { createRequire } = await import("module");
    const require = createRequire(import.meta.url);
    const { restrictPrivateKeyPermissions, PRIVATE_KEY_MODE } = require("../../src/mitm/cert/keyPermissions.js");
    expect(PRIVATE_KEY_MODE).toBe(0o600);
    expect(restrictPrivateKeyPermissions(null)).toBe(false);
    expect(restrictPrivateKeyPermissions("/definitely/not/here/rootCA.key")).toBe(false);
    const fs = await import("fs");
    const os = await import("os");
    const path = await import("path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-keyperm-"));
    const keyPath = path.join(dir, "rootCA.key");
    fs.writeFileSync(keyPath, "placeholder-key-content\n");
    expect(typeof restrictPrivateKeyPermissions(keyPath)).toBe("boolean");
    if (process.platform !== "win32") {
      expect(fs.statSync(keyPath).mode & 0o777).toBe(0o600);
    }
  });
});

describe("A7 Codex handshake hold and tool-schema strip", () => {
  it("strips lookaround and uniqueItems, keeps clean patterns and literal data", async () => {
    const { stripCodexUnsupportedPatterns } = await import("../../open-sse/utils/codexToolSchema.js");
    const stats = { removed: 0 };
    const schema = {
      type: "object",
      properties: {
        a: { type: "string", pattern: "^(?!x).+$" },
        b: { type: "string", pattern: "^[a-z]+$" },
        c: { type: "array", uniqueItems: true, items: { type: "string" } },
        pattern: { type: "string", default: { pattern: "(?=x)" } },
      },
    };
    const out = stripCodexUnsupportedPatterns(schema, stats);
    expect(out.properties.a.pattern).toBeUndefined();
    expect(out.properties.b.pattern).toBe("^[a-z]+$");
    expect(out.properties.c.uniqueItems).toBeUndefined();
    expect(out.properties.pattern.default.pattern).toBe("(?=x)");
    expect(stats.removed).toBe(2);
  });

  it("holds handshake frames and still detects a later overload", async () => {
    const { CodexExecutor } = await import("../../open-sse/executors/codex.js");
    const executor = new CodexExecutor();
    const text = [
      "event: response.created",
      'data: {"type":"response.created","response":{"id":"resp_1"}}',
      "",
      "event: response.in_progress",
      'data: {"type":"response.in_progress","response":{"id":"resp_1"}}',
      "",
      "event: response.metadata",
      'data: {"type":"response.metadata","response":{"id":"resp_1"}}',
      "",
      "event: error",
      'data: {"type":"error","error":{"type":"server_is_overloaded","message":"try again"}}',
      "",
    ].join("\n");
    const response = new Response(textStream(text), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    const peek = await executor._peekSseTransientError(response);
    expect(peek.matched).toBeTruthy();
    expect(peek.startupOverload).toBe(true);
  });

  // A keepalive is a bare comment frame (": ping"). It used to be charged to the
  // same sixteen-frame budget as a handshake, so a long queue that heartbeats
  // before its overload released the stream untouched at sixteen — committing
  // the empty 200 the handshake hold exists to prevent.
  it("many keepalives before an overload do NOT spend the handshake budget — the overload is still caught", async () => {
    const { CodexExecutor } = await import("../../open-sse/executors/codex.js");
    const executor = new CodexExecutor();
    const frames = [
      "event: response.created",
      'data: {"type":"response.created","response":{"id":"resp_1"}}',
      "",
      ...Array.from({ length: 60 }, () => [": ping", ""]).flat(),
      "event: error",
      'data: {"type":"error","error":{"type":"server_is_overloaded","message":"try again"}}',
      "",
    ];
    const response = new Response(textStream(frames.join("\n")), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    const peek = await executor._peekSseTransientError(response);
    expect(peek.matched).toBe("server_is_overloaded");
    expect(peek.startupOverload).toBe(true);
  });

  it("the handshake budget still bounds a stream of nothing but handshakes — past sixteen it releases", async () => {
    const { CodexExecutor } = await import("../../open-sse/executors/codex.js");
    const executor = new CodexExecutor();
    const handshake = ["event: response.metadata", 'data: {"type":"response.metadata","response":{"id":"resp_1"}}', ""];
    const frames = [...Array.from({ length: 40 }, () => handshake).flat()];
    const response = new Response(textStream(frames.join("\n")), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    const peek = await executor._peekSseTransientError(response);
    // released untouched: no overload was seen, and the bytes come back whole
    expect(peek.matched).toBeNull();
    expect(peek.replacementBody).toBeTruthy();
  });

  it("reassembles a healthy handshake-plus-output stream byte-identical", async () => {
    const { CodexExecutor } = await import("../../open-sse/executors/codex.js");
    const executor = new CodexExecutor();
    const text = [
      "event: response.created",
      'data: {"type":"response.created","response":{"id":"resp_1"}}',
      "",
      "event: response.metadata",
      'data: {"type":"response.metadata","response":{"id":"resp_1"}}',
      "",
      "event: response.output_text.delta",
      'data: {"type":"response.output_text.delta","delta":"OK"}',
      "",
    ].join("\n");
    const response = new Response(textStream(text), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    const peek = await executor._peekSseTransientError(response);
    expect(peek.matched).toBeNull();
    await expect(new Response(peek.replacementBody).text()).resolves.toBe(text);
  });
});
