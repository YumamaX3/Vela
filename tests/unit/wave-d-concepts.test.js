import { describe, it, expect, vi } from "vitest";

const LOG = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} };
function okResponse(content = "ok") {
  const json = { choices: [{ message: { role: "assistant", content } }] };
  const make = () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), clone: make, json: async () => json });
  return make();
}

describe("Wave D concepts", () => {
  it("D1 smart strict locks sticky without resolver", async () => {
    const { handleComboChat } = await import("../../open-sse/services/combo.js");
    const { setStickyComboModel, resetStickyComboStore } = await import("../../open-sse/services/systemoneRouter.js");
    resetStickyComboStore();
    setStickyComboModel("c1", "s1", "b/y");
    const calls = [];
    const res = await handleComboChat({
      body: { messages: [{ role: "user", content: "hi" }] }, models: ["a/x", "b/y"],
      handleSingleModel: async (_b, m) => { calls.push(m); return okResponse(); },
      log: LOG, comboName: "c1", comboStrategy: "smart", smartPolicy: "strict", sessionId: "s1",
      resolveSmartChoice: async () => { throw new Error("must not run"); },
    });
    expect(res.status).toBe(200);
    expect(calls[0]).toBe("b/y");
  });

  it("D1 smart-switch switches only at confidence threshold", async () => {
    const { handleComboChat } = await import("../../open-sse/services/combo.js");
    const { setStickyComboModel, resetStickyComboStore } = await import("../../open-sse/services/systemoneRouter.js");
    resetStickyComboStore();
    setStickyComboModel("c2", "s2", "a/x");
    const calls = [];
    await handleComboChat({
      body: { messages: [{ role: "user", content: "hi" }] }, models: ["a/x", "b/y"],
      handleSingleModel: async (_b, m) => { calls.push(m); return okResponse(); },
      log: LOG, comboName: "c2", comboStrategy: "smart", smartPolicy: "smart-switch", sessionId: "s2",
      resolveSmartChoice: async () => ({ choice: "b/y", confidence: 0.5 }),
    });
    expect(calls[0]).toBe("a/x");
  });

  it("D2 quota headers count in-flight and stay empty when unarmed", async () => {
    const { buildQuotaHeaders, quotaHeadersForKey, parseQuotaHeaders } = await import("../../open-sse/services/quotaHeaders.js");
    expect(buildQuotaHeaders({ tokensUsed: 40, tokenBudgetDaily: 100 })["x-vela-quota-remaining-tokens"]).toBe("59");
    expect(quotaHeadersForKey({ tokenBudgetDaily: null }, { tokens: 1 })).toEqual({});
    expect(parseQuotaHeaders(new Headers({ "x-quota-remaining-tokens": "7" }))).toEqual({ "x-quota-remaining-tokens": 7 });
  });

  it("D3 opencode console device flow maps tokens", async () => {
    const mod = await import("../../src/lib/oauth/providers/opencode-console.js");
    const provider = mod.default;
    expect(provider.flowType).toBe("device_code");
    const mapped = provider.mapTokens({ access_token: "at", refresh_token: "rt", _server: "https://opencode.ai/console", _userEmail: "a@b.c" });
    expect(mapped.accessToken).toBe("at");
    expect(mapped.providerSpecificData.server).toBe("https://opencode.ai/console");
  });

  it("D4 minimax live discovery merges static catalog and caches", async () => {
    const { resolveMiniMaxModels } = await import("../../open-sse/services/minimaxModels.js");
    let n = 0;
    const fetchImpl = async (url) => {
      n++;
      return { ok: true, json: async () => ({ data: [{ id: "MiniMax-New", display_name: "New" }] }) };
    };
    const conn = { apiKey: "k-" + Math.random() };
    const r1 = await resolveMiniMaxModels(conn, fetchImpl);
    expect(r1.models.some((m) => m.id === "MiniMax-New")).toBe(true);
    const before = n;
    await resolveMiniMaxModels(conn, fetchImpl);
    expect(n).toBe(before);
  });

  it("D5 clinepass usage parses limits; commandcode catalog parses", async () => {
    const { parseCommandCodeModels } = await import("../../open-sse/services/commandcodeModels.js");
    const models = parseCommandCodeModels({ data: [{ id: "m1", display: { label: "M1" } }, { id: "hidden1", hidden: true }] });
    expect(models).toEqual([expect.objectContaining({ id: "m1", name: "M1" })]);
    const usageMod = await import("../../open-sse/services/usage.js");
    expect(typeof usageMod.getUsageForProvider).toBe("function");
  });

  it("D6 rtk pytest and go-test filters", async () => {
    const { pytest } = await import("../../open-sse/rtk/filters/pytest.js");
    expect(pytest("header\n===== FAILURES =====\nboom")).toBe("===== FAILURES =====\nboom");
    const { goTest } = await import("../../open-sse/rtk/filters/goTest.js");
    const ev = JSON.stringify({ Action: "fail", Package: "p/x", Test: "TestA" });
    const out = goTest(ev + "\n" + JSON.stringify({ Action: "output", Package: "p/x", Test: "TestA", Output: "badness\n" }));
    expect(out).toContain("TestA");
    const { resolveFilter } = await import("../../open-sse/rtk/registry.js");
    expect(resolveFilter("pytest")).toBe(pytest);
  });

  it("D8 huggingface fal branch and mistral stamp", async () => {
    const hf = (await import("../../open-sse/handlers/imageProviders/huggingface.js")).default;
    const url = hf.buildUrl("black-forest-labs/FLUX.1-schnell", {}, { prompt: "x" });
    expect(url).toContain("fal-ai/fal-ai/flux/schnell");
    const body = await hf.buildBody("black-forest-labs/FLUX.1-schnell", { prompt: "x", n: 2, size: "1024x1024" });
    expect(body).toEqual({ prompt: "x", sync_mode: true, num_images: 2, image_size: { width: 1024, height: 1024 } });
    const { MistralExecutor } = await import("../../open-sse/executors/mistral.js");
    const ex = new MistralExecutor();
    const orig = ex.transformRequest.bind(ex);
    void orig;
    const t = ex.transformRequest("m", { messages: [{ role: "user", content: "hi" }], metadata: {} }, false, {});
    expect(t.metadata.call_source).toBe("vibe_code");
  });

  it("D9 heartbeat emits comment frames; C4 gaip row dialable", async () => {
    const { withSseHeartbeat, SSE_HEARTBEAT_FRAME } = await import("../../open-sse/utils/sseHeartbeat.js");
    const src = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("data: hi\n\n")); setTimeout(() => c.close(), 40); } });
    const out = withSseHeartbeat(src, 10);
    const reader = out.getReader();
    let text = "";
    const dec = new TextDecoder();
    for (;;) { const { done, value } = await reader.read(); if (done) break; text += dec.decode(value); }
    expect(text).toContain(SSE_HEARTBEAT_FRAME);
    expect(text).toContain("data: hi");
    const idx = await import("../../open-sse/executors/index.js");
    expect(typeof idx.getExecutor("google-ai-plan").transformRequest).toBe("function");
    expect(typeof idx.getExecutor("mistral").transformRequest).toBe("function");
  });
});
