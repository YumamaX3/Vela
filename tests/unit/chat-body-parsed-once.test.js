// The chat request body was parsed twice whenever the semantic cache is on.
//
// The completions route parses a clone of the request to build the cache key,
// then handed the original request to handleChat — whose gate parsed it again.
// Cloning tees the body, so the payload was held twice and parsed twice.
//
// The gate now reuses a body the caller hands over on clientRawRequest, and the
// route hands over the one it parsed. Pinned on the REAL handler with a real
// Request whose .json() is counted: the gate's admission refusal (a body past
// the model's context window) turns the request back at a known point AFTER the
// parse, so the count is exact.
import { describe, expect, it, vi } from "vitest";

const settingsState = vi.hoisted(() => ({ current: { requireApiKey: false } }));
vi.mock("@/lib/localDb", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getSettings: async () => settingsState.current };
});

const { handleChat } = await import("@/sse/handlers/chat.js");

const huge = () => ({
  model: "anthropic/claude-opus-4.6",
  messages: [{ role: "user", content: "x".repeat(5000000) }],
});

// A real Request whose .json() is counted on the instance itself.
function countedRequest(payload) {
  const request = new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  request.jsonCalls = 0;
  const original = request.json.bind(request);
  request.json = async (...args) => {
    request.jsonCalls += 1;
    return original(...args);
  };
  return request;
}

describe("the chat body is parsed once", () => {
  it("without a handed-over body the gate parses the request exactly once", async () => {
    const request = countedRequest(huge());
    const response = await handleChat(request);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("context window");
    expect(request.jsonCalls).toBe(1);
  });

  it("with a body handed over the gate does NOT touch the request body", async () => {
    const request = countedRequest(huge());
    // The route's shape: endpoint, the body it already parsed, the headers.
    const clientRawRequest = { endpoint: "/v1/chat/completions", body: huge(), headers: {} };
    const response = await handleChat(request, clientRawRequest);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("context window");
    expect(request.jsonCalls).toBe(0);
  });

  it("the handed-over body IS the one the gate acts on (same object, same refusal)", async () => {
    const request = countedRequest({ model: "anthropic/claude-opus-4.6", messages: [{ role: "user", content: "tiny" }] });
    const handed = huge();
    const response = await handleChat(request, { endpoint: "/v1/chat/completions", body: handed, headers: {} });
    // The request's own body is small and would have passed; only the handed
    // body is too large — the refusal proves which body the gate read.
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("context window");
    expect(request.jsonCalls).toBe(0);
  });

  it("a waterlogged body still answers the structured 400 when no body is handed over", async () => {
    const request = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    const response = await handleChat(request);
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("Invalid JSON body");
  });

  it("an explicitly empty handed-over body is not mistaken for 'none provided'", async () => {
    // `{}` is a parsed body — a falsy check would send the gate back to parse.
    const request = countedRequest(huge());
    const response = await handleChat(request, { endpoint: "/v1/chat/completions", body: {}, headers: {} });
    expect(request.jsonCalls).toBe(0);
    expect(response.status).toBe(400);
  });
});
