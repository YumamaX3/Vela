// Executors are module-load singletons — `getExecutor()` returns one instance
// per provider for the life of the process. A per-request value kept on `this`
// is shared by every concurrent request, and two of them cross.
//
// grok-cli kept FIVE such fields (session id, request id, turn index, model, and
// an agent id it also rewrote per connection); gemini-cli kept one (the model
// that names the user agent). Every per-request value now rides as a call-local
// — grok on a non-enumerable envelope on the request's own body plus the base's
// request context for the agent id, gemini off the transformed body itself.
//
// The one exception, recorded: grok's agent id is a PER-PROCESS identity and
// stays memoised on the instance — but a connection carrying its own device id
// must never inherit another's.
//
// These cases interleave requests on ONE instance and assert each keeps its own.
import { describe, expect, it } from "vitest";
import { GrokCliExecutor } from "../../open-sse/executors/grok-cli.js";
import { GeminiCLIExecutor } from "../../open-sse/executors/gemini-cli.js";
import { geminiCLIUserAgent } from "../../open-sse/config/appConstants.js";

const grokBody = (sessionKey, text = "hello") => ({
  model: "grok-4.6",
  session_id: sessionKey,
  input: [{ type: "message", role: "user", content: [{ type: "input_text", text }] }],
});
const grokCreds = (connectionId, extra = {}) => ({
  accessToken: "PLACEHOLDER-token",
  connectionId,
  providerSpecificData: extra,
});

// The full base sequence for one request, exactly as base.execute runs it.
function runGrok(ex, body, creds) {
  const requestOptions = { rawBody: body };
  const url = ex.buildUrl("grok-4.6", true, 0, creds, requestOptions);
  const transformed = ex.transformRequest("grok-4.6", body, true, creds);
  requestOptions.body = transformed;
  const headers = ex.buildHeaders(creds, true, url, "grok-4.6", transformed, requestOptions);
  return { transformed, headers };
}

describe("grok-cli — each request keeps its own identity on one instance", () => {
  it("two conversations get different session ids, conv ids and request ids", () => {
    const ex = new GrokCliExecutor();
    const a = runGrok(ex, grokBody("grok-conv-a"), grokCreds("c1"));
    const b = runGrok(ex, grokBody("grok-conv-b"), grokCreds("c1"));

    expect(a.headers["x-grok-session-id"]).not.toBe(b.headers["x-grok-session-id"]);
    expect(a.headers["x-grok-conv-id"]).toBe(a.headers["x-grok-session-id"]);
    expect(b.headers["x-grok-conv-id"]).toBe(b.headers["x-grok-session-id"]);
    expect(a.headers["x-grok-req-id"]).not.toBe(b.headers["x-grok-req-id"]);
  });

  it("interleaved: A's session and model are unchanged after B ran on the same instance", () => {
    const ex = new GrokCliExecutor();
    const a1 = runGrok(ex, grokBody("grok-conv-a"), grokCreds("c1"));
    runGrok(ex, grokBody("grok-conv-b"), grokCreds("c1"));
    const a2 = runGrok(ex, grokBody("grok-conv-a"), grokCreds("c1"));

    expect(a2.headers["x-grok-session-id"]).toBe(a1.headers["x-grok-session-id"]);
    expect(a2.headers["x-grok-model-override"]).toBe(a1.headers["x-grok-model-override"]);
    // The turn index is MONOTONIC per session: a later request in the same
    // conversation carries a later number — never one borrowed from B.
    expect(Number(a2.headers["x-grok-turn-idx"])).toBeGreaterThan(Number(a1.headers["x-grok-turn-idx"]));
  });

  it("B's turn index is never seeded by A's — a fresh conversation starts at 1", () => {
    const ex = new GrokCliExecutor();
    runGrok(ex, grokBody("grok-conv-seed-a", "a1"), grokCreds("c1"));
    runGrok(ex, grokBody("grok-conv-seed-a", "a2"), grokCreds("c1"));
    runGrok(ex, grokBody("grok-conv-seed-a", "a3"), grokCreds("c1"));
    const fresh = runGrok(ex, grokBody("grok-conv-fresh-b", "b1"), grokCreds("c1"));

    expect(fresh.headers["x-grok-turn-idx"]).toBe("1");
  });

  it("the model override names THIS request's model, not the previous request's", () => {
    const ex = new GrokCliExecutor();
    const first = runGrok(ex, { ...grokBody("grok-conv-a"), model: "grok-4.6" }, grokCreds("c1"));
    const second = runGrok(ex, { ...grokBody("grok-conv-b"), model: "grok-4" }, grokCreds("c1"));

    expect(first.headers["x-grok-model-override"]).toContain("4.6");
    expect(second.headers["x-grok-model-override"]).not.toContain("4.6");
  });

  it("a connection with its own device id never inherits another connection's agent id", () => {
    const ex = new GrokCliExecutor();
    const withDevice = runGrok(ex, grokBody("grok-conv-a"), grokCreds("c1", { deviceId: "device-AAA" }));
    const other = runGrok(ex, grokBody("grok-conv-b"), grokCreds("c2", { agentId: "device-BBB" }));

    expect(withDevice.headers["x-grok-agent-id"]).toBe("device-AAA");
    expect(other.headers["x-grok-agent-id"]).toBe("device-BBB");
  });

  it("the turn index advances within a conversation and is counted per conversation", () => {
    const ex = new GrokCliExecutor();
    const key = "grok-conv-turn";
    const one = runGrok(ex, grokBody(key, "first"), grokCreds("c1"));
    const two = runGrok(ex, grokBody(key, "second"), grokCreds("c1"));
    const other = runGrok(ex, grokBody("grok-conv-unrelated", "elsewhere"), grokCreds("c1"));

    expect(Number(two.headers["x-grok-turn-idx"])).toBeGreaterThan(Number(one.headers["x-grok-turn-idx"]));
    // a conversation never touched before starts its own count
    expect(Number(other.headers["x-grok-turn-idx"])).toBe(1);
  });

  it("the per-request envelope never travels upstream", () => {
    const ex = new GrokCliExecutor();
    const { transformed } = runGrok(ex, grokBody("grok-conv-a"), grokCreds("c1"));

    expect(JSON.stringify(transformed)).not.toContain("__grokRequest");
    expect(Object.keys(transformed)).not.toContain("__grokRequest");
  });

  it("the instance keeps only the per-process agent memo — no per-request field", () => {
    const ex = new GrokCliExecutor();
    runGrok(ex, grokBody("grok-conv-a"), grokCreds("c1"));

    expect(Object.keys(ex).filter((k) => /^_/.test(k))).toEqual(["_agentId"]);
  });
});

describe("gemini-cli — the user agent names THIS request's model", () => {
  const run = (ex, model, creds) => {
    const transformed = ex.transformRequest(model, { contents: [] }, true, creds);
    return ex.buildHeaders(creds, true, "https://x", model, transformed);
  };
  const creds = { accessToken: "PLACEHOLDER-token", projectId: "proj-1" };

  it("two models on one instance each get their own user agent", () => {
    const ex = new GeminiCLIExecutor();
    const a = run(ex, "gemini-4.7-pro", creds);
    const b = run(ex, "gemini-4.7-flash", creds);

    expect(a["User-Agent"]).toBe(geminiCLIUserAgent("gemini-4.7-pro"));
    expect(b["User-Agent"]).toBe(geminiCLIUserAgent("gemini-4.7-flash"));
  });

  it("interleaved: A's user agent is unchanged after B ran on the same instance", () => {
    const ex = new GeminiCLIExecutor();
    const a1 = run(ex, "gemini-4.7-pro", creds)["User-Agent"];
    run(ex, "gemini-4.7-flash", creds);
    const a2 = run(ex, "gemini-4.7-pro", creds)["User-Agent"];

    expect(a2).toBe(a1);
  });

  it("an already-wrapped body (its model carried inside) still names the right model", () => {
    const ex = new GeminiCLIExecutor();
    const wrapped = { project: "proj-1", model: "gemini-4.7-pro", request: { contents: [] } };
    const transformed = ex.transformRequest("gemini-4.7-pro", wrapped, true, creds);
    const headers = ex.buildHeaders(creds, true, "https://x", "gemini-4.7-pro", transformed);

    expect(headers["User-Agent"]).toBe(geminiCLIUserAgent("gemini-4.7-pro"));
  });

  it("the instance keeps no per-request field", () => {
    const ex = new GeminiCLIExecutor();
    run(ex, "gemini-4.7-pro", creds);

    expect(Object.keys(ex).filter((k) => /^_/.test(k))).toEqual([]);
  });
});
