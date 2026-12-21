// The chat path keeps the proxy pool's "fail rather than fall back to direct" promise.
//
// `strictProxy` lived on the pool row and reached the usage / quota doors through
// buildProxyOptionsPayload — but auth.js stamped only four routing fields on the
// credential and left it behind, so the chat path (the one carrying most traffic)
// silently egressed DIRECT whenever the operator's proxy was down. The dashboard
// promises the switch for the whole pool.
//
// Real handleChatCore with a recording executor (the payload is read off the call),
// then the REAL proxyAwareFetch to prove what the payload does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { executeMock } = vi.hoisted(() => ({ executeMock: vi.fn() }));

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: () => ({ noAuth: true, execute: executeMock }),
}));
vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: async () => ({
    logClientRawRequest: vi.fn(), logRawRequest: vi.fn(), logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn(),
  }),
}));
vi.mock("../../open-sse/utils/stream.js", () => ({
  COLORS: { red: "", reset: "" },
  createPassthroughStreamWithLogger: vi.fn(() => new TransformStream()),
}));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
}));

const { handleChatCore } = await import("../../open-sse/handlers/chatCore.js");

const LOG = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const PROXY = "http://203.0.113.7:1080"; // TEST-NET-3 — never a live proxy

async function runChat(psd) {
  executeMock.mockResolvedValue({
    response: new Response(JSON.stringify({ id: "x", object: "chat.completion", choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop", index: 0 }] }), { status: 200, headers: { "content-type": "application/json" } }),
    url: "https://api.openai.com/v1/chat/completions",
    headers: {},
    transformedBody: null,
  });
  await handleChatCore({
    body: { model: "gpt-4o", stream: false, messages: [{ role: "user", content: "hello" }] },
    modelInfo: { provider: "openai", model: "gpt-4o" },
    credentials: { apiKey: "test-key", providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: PROXY, ...psd } },
    log: LOG,
    connectionId: "test-conn",
    rtkEnabled: false, cavemanEnabled: false, ponytailEnabled: false,
    clientRawRequest: { endpoint: "/v1/chat/completions", body: {}, headers: { accept: "application/json" } },
  });
  const call = executeMock.mock.calls[executeMock.mock.calls.length - 1];
  return call[0].proxyOptions;
}

beforeEach(() => { vi.clearAllMocks(); global.fetch = vi.fn(async () => new Response("direct", { status: 200 })); });
afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock("undici"); vi.resetModules(); });

describe("the chat path carries the pool's strictProxy switch", () => {
  it("strictProxy:true on the credential reaches the executor's proxyOptions", async () => {
    const opts = await runChat({ connectionProxyStrict: true });
    expect(opts.strictProxy).toBe(true);
    expect(opts.connectionProxyUrl).toBe(PROXY);
  });

  it("a pool WITHOUT the switch keeps today's behaviour — no strict flag, fall back to direct", async () => {
    const opts = await runChat({});
    expect(opts.strictProxy).toBe(false);
  });

  it("a false switch is false, never truthy-by-presence", async () => {
    const opts = await runChat({ connectionProxyStrict: false });
    expect(opts.strictProxy).toBe(false);
  });
});

// What the payload DOES: the real proxyAwareFetch against a proxy that cannot be built.
// proxyAwareFetch wraps fetch in its own patched function, so the spy is not
// directly assertable — each case names its path by what comes back instead
// (the thrown error text, or the body the direct fetch answered).
describe("and a strict pool refuses rather than going direct", () => {
  const proxied = (extra) => ({ connectionProxyEnabled: true, connectionProxyUrl: PROXY, ...extra });
  const deadProxy = async () => {
    vi.doMock("undici", () => ({ Socks5ProxyAgent: undefined, ProxyAgent: undefined }));
    return import("../../open-sse/utils/proxyFetch.js");
  };

  it("with strictProxy, an unusable proxy THROWS naming strictProxy — the request never goes direct", async () => {
    const { proxyAwareFetch } = await deadProxy();

    await expect(proxyAwareFetch("https://api.openai.com/v1/x", {}, proxied({ strictProxy: true }))).rejects.toThrow(/Proxy required but failed \(strictProxy=true\)/);
  });

  it("without strictProxy, the same dead proxy FALLS BACK to a direct fetch", async () => {
    const { proxyAwareFetch } = await deadProxy();

    const res = await proxyAwareFetch("https://api.openai.com/v1/x", {}, proxied({ strictProxy: false }));
    expect(await res.text()).toBe("direct");
  });
});
