import { describe, expect, it } from "vitest";

describe("Wave E concepts", () => {
  it("E3 admission fails open on unknown models and refuses proven overflows", async () => {
    const { checkAdmission } = await import("../../open-sse/services/admissionLimits.js");
    const big = { messages: [{ role: "user", content: "x".repeat(900000) }] };
    const unknown = checkAdmission({ body: big, modelStr: "acme/unknown-model" });
    expect(unknown.ok).toBe(true);
    expect(unknown.known).toBe(false);
    const known = checkAdmission({ body: big, modelStr: "anthropic/claude-opus-4.6" });
    expect(known.known).toBe(true);
    // 900k chars / 4 = 225k tokens, under the 1M window: passes context, logged.
    expect(known.ok).toBe(true);
    const huge = { messages: [{ role: "user", content: "x".repeat(5000000) }] };
    const refused = checkAdmission({ body: huge, modelStr: "anthropic/claude-opus-4.6" });
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe("context_length_exceeded");
    expect(refused.status).toBe(400);
    const tiny = { messages: [{ role: "user", content: "hi" }] };
    const budget = checkAdmission({
      body: tiny, modelStr: "anthropic/claude-opus-4.6",
      key: { tokenBudgetDaily: 10 }, tokensUsedToday: 999,
    });
    expect(budget.ok).toBe(false);
    expect(budget.code).toBe("budget_exceeded");
    expect(budget.status).toBe(429);
  });


  it("E6 free-pi version resolution clamps at latest and lifts to min", async () => {
    const { resolveClientVersion, isDailyQuotaCode, compareVersions } = await import("../../open-sse/executors/freepi.js");
    expect(compareVersions("0.7", "0.6.16")).toBe(1);
    expect(resolveClientVersion("9.9.9", { min: "0.5", latest: "0.6.28" })).toBe("0.6.28");
    expect(resolveClientVersion("0.1", { min: "0.7", latest: "0.6.28" })).toBe("0.7");
    expect(resolveClientVersion("", { min: "", latest: "" })).toBe("0.6.28");
    expect(isDailyQuotaCode("insufficient_quota")).toBe(true);
    expect(isDailyQuotaCode("rate_limit_exceeded")).toBe(false);
  });

  it("E6 free-pi executor is specialized and registry row is dialable", async () => {
    const idx = await import("../../open-sse/executors/index.js");
    expect(idx.hasSpecializedExecutor("free-pi")).toBe(true);
    expect(idx.hasSpecializedExecutor("fp")).toBe(true);
    const { PROVIDERS } = await import("../../open-sse/providers/index.js");
    expect(PROVIDERS["free-pi"]?.baseUrl).toContain("api.freepi.ai");
  });

  it("E4 search intercept kernel detects undefined search calls and defaults off", async () => {
    const { detectUndefinedSearchCall, searchInterceptEnabled } = await import("../../open-sse/services/searchIntercept.js");
    expect(searchInterceptEnabled({})).toBe(false);
    expect(searchInterceptEnabled({ VELA_SEARCH_INTERCEPT: "on" })).toBe(true);
    const hit = detectUndefinedSearchCall(
      { tools: [{ function: { name: "calc" } }] },
      { choices: [{ message: { tool_calls: [{ function: { name: "web_search", arguments: JSON.stringify({ query: "vela tides" }) } }] } }] },
    );
    expect(hit).toEqual({ intercept: true, query: "vela tides", toolName: "web_search" });
    const declared = detectUndefinedSearchCall(
      { tools: [{ function: { name: "web_search" } }] },
      { choices: [{ message: { tool_calls: [{ function: { name: "web_search", arguments: JSON.stringify({ query: "x" }) } }] } }] },
    );
    expect(declared.intercept).toBe(false);
  });

  it("search callers build desearch, keenable and specstream requests", async () => {
    const { buildSearchRequest } = await import("../../open-sse/handlers/search/callers.js");
    const de = buildSearchRequest({ id: "desearch", baseUrl: "https://api.desearch.ai/web" }, { query: "q x", maxResults: 5, token: "tok", offset: 10 });
    expect(de.url).toContain("query=q+x");
    expect(de.url).toContain("start=10");
    expect(de.init.method).toBe("GET");
    expect(de.init.headers.Authorization).toBe("tok");
    const ke = buildSearchRequest({ id: "keenable", baseUrl: "https://api.keenable.ai/v1/search" }, { query: "q", maxResults: 5, token: "k" });
    expect(JSON.parse(ke.init.body)).toEqual({ query: "q" });
    expect(ke.init.headers["x-api-key"]).toBe("k");
    const sp = buildSearchRequest(
      { id: "specstream", baseUrl: "https://api.specstream.ai/v1/web-search" },
      { query: "q", maxResults: 99, token: "t", searchType: "web", providerOptions: { speed: "fast" } },
    );
    expect(sp.url).toContain("q=q");
    expect(sp.url).toContain("num=20");
    expect(sp.url).toContain("speed=fast");
    expect(sp.init.method).toBe("GET");
  });

  it("E5 ACP transport scrubs env, denies host tools and confines the bridge", async () => {
    const { scrubEnv, isDeniedHostTool, startMcpBridge, ACP_DENIED_HOST_TOOLS } = await import("../../open-sse/services/acpTransport.js");
    const env = scrubEnv({ PATH: "/bin", SECRET_TOKEN: "nope", HOME: "/x" });
    expect(env.PATH).toBe("/bin");
    expect(env.SECRET_TOKEN).toBeUndefined();
    expect(ACP_DENIED_HOST_TOOLS).toContain("bash");
    expect(isDeniedHostTool("bash")).toBe(true);
    expect(isDeniedHostTool("my_declared_tool")).toBe(false);
    const bridge = await startMcpBridge([{ name: "lookup" }, { name: "bash" }]);
    expect(bridge.tools).toEqual(["lookup"]);
    const denied = await fetch(bridge.url, { method: "POST", body: JSON.stringify({ params: { name: "bash" } }) });
    expect(denied.status).toBe(403);
    const undeclared = await fetch(bridge.url, { method: "POST", body: JSON.stringify({ params: { name: "nope" } }) });
    expect(undeclared.status).toBe(404);
    await bridge.close();
  });

  it("E7 OTLP payload maps log rows, strips secret meta, and exports only when armed", async () => {
    const { buildOtlpPayload, otlpEnabled, recordAuditEvent } = await import("../../src/lib/observ/auditOtlp.js");
    expect(otlpEnabled({})).toBe(false);
    const payload = buildOtlpPayload([{
      ts: 1_700_000_000_000, lvl: 30, stream: "request", reqId: "r1", upstreamId: "u1",
      provider: "openai", tag: "audit", msg: "ok", meta: { model: "gpt-x", apiToken: "secret-value" },
    }]);
    const rec = payload.resourceLogs[0].scopeLogs[0].logRecords[0];
    expect(rec.body.stringValue).toBe("ok");
    expect(rec.timeUnixNano).toBe("1700000000000000000");
    const keys = rec.attributes.map((a) => a.key);
    expect(keys).toContain("vela.meta.model");
    expect(keys.some((k) => k.includes("apiToken"))).toBe(false);
    const shipped = [];
    const res = await recordAuditEvent((e) => shipped.push(e), { lvl: 20, msg: "hello" }, { env: {} });
    expect(res).toEqual({ shipped: true, exported: false });
    expect(shipped[0].tag).toBe("audit");
    expect(shipped[0].stream).toBe("request");
  });

  it("D2 quota capture parses inbound headers", async () => {
    const { parseQuotaHeaders } = await import("../../open-sse/services/quotaHeaders.js");
    expect(parseQuotaHeaders(new Headers({ "x-quota-remaining-tokens": "7" }))).toEqual({ "x-quota-remaining-tokens": 7 });
    expect(parseQuotaHeaders(new Headers())).toEqual({});
  });

  it("Gemini Live STT model row carries the transport marker", async () => {
    const gemini = (await import("../../open-sse/providers/registry/gemini.js")).default;
    const live = (gemini.models || []).filter((m) => m.transport === "gemini-live");
    expect(live.length).toBe(1);
    expect(live[0].kind).toBe("stt");
  });

  it("ACP registry rows exist without a dialable HTTP transport", async () => {
    const oc = (await import("../../open-sse/providers/registry/opencode-acp.js")).default;
    const agy = (await import("../../open-sse/providers/registry/agy-acp.js")).default;
    expect(oc.id).toBe("opencode-acp");
    expect(agy.id).toBe("agy-acp");
    expect(oc.transport).toBeUndefined();
    expect(agy.transport).toBeUndefined();
  });
});
