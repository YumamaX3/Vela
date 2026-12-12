import { describe, it, expect, vi, beforeEach } from "vitest";
import { orderClaudeHeaders, isClaudeTlsCertError, isClaudeTlsReady, __test__ } from "../../open-sse/services/claudeTlsClient.js";
import { storeClaudeThinking, restoreClaudeThinking, rememberClaudeSignatures, isKnownClaudeSignature, buildThinkingRecoveryBody, clearClaudeThinkingStore, forgetClaudeThinking } from "../../open-sse/services/claudeThinkingStore.js";
import { generateDpopKey, signDpopProof, isDpopPrivateJwk, sha256Base64Url } from "../../open-sse/utils/dpop.js";
import { probeAndReleaseLock, usageShowsQuotaBack, isFirmAuthLock, buildLockReleaseUpdate, resetLockReleaseProbeForTests, LOCK_PROBE_MIN_INTERVAL_MS } from "../../open-sse/services/lockReleaseProbe.js";
import { DefaultExecutor } from "../../open-sse/executors/default.js";
import { ClaudeExecutor } from "../../open-sse/executors/claude.js";

beforeEach(() => { clearClaudeThinkingStore(); resetLockReleaseProbeForTests(); });

describe("C1 claudeTlsClient", () => {
  it("orders headers in Claude Code order with canonical casing and adds Host/Connection/Accept-Encoding/Content-Length", () => {
    const ordered = orderClaudeHeaders(
      { "content-type": "application/json", authorization: "Bearer x", "anthropic-version": "2023-06-01", "x-custom": "1" },
      "https://api.anthropic.com/v1/messages?beta=true",
      "{\"a\":1}"
    );
    const names = ordered.map(([n]) => n);
    expect(names[0]).toBe("Authorization");
    expect(names).toContain("Content-Type");
    expect(names).toContain("anthropic-version");
    expect(names).toContain("Host");
    expect(names).toContain("Connection");
    expect(names).toContain("Accept-Encoding");
    expect(names).toContain("Content-Length");
    expect(ordered.find(([n]) => n === "Host")[1]).toBe("api.anthropic.com");
    expect(ordered.find(([n]) => n === "Content-Length")[1]).toBe(String(Buffer.byteLength("{\"a\":1}")));
    // unknown header kept after known block
    expect(names.indexOf("x-custom")).toBeGreaterThan(names.indexOf("Content-Length"));
  });
  it("classifies only cert errors for native fallback", () => {
    expect(isClaudeTlsCertError(new Error("self-signed certificate"))).toBe(true);
    expect(isClaudeTlsCertError(new Error("CERTIFICATE_VERIFY_FAILED"))).toBe(true);
    expect(isClaudeTlsCertError(new Error("socket hang up"))).toBe(false);
  });
  it("isClaudeTlsReady is non-blocking boolean (false until wreq loads, never throws)", () => {
    expect(typeof isClaudeTlsReady()).toBe("boolean");
  });
  it("exposes captured TLS options with HTTP1 alpn", () => {
    expect(__test__.CLAUDE_CODE_TLS_OPTIONS.alpnProtocols).toEqual(["HTTP1"]);
    expect(__test__.CLAUDE_CODE_HEADER_ORDER[0]).toBe("Accept");
  });
  it("DefaultExecutor only uses Claude wire for claude provider to api.anthropic.com when TLS ready", () => {
    const ex = new DefaultExecutor("claude");
    // wreq not installed in test env, so ready is false: must stay native.
    expect(ex.usesClaudeCodeWire({ model: "claude-sonnet-4-5", stream: true, credentials: {} })).toBe(false);
    const other = new DefaultExecutor("openai");
    expect(other.usesClaudeCodeWire({ model: "gpt-4", stream: true, credentials: {} })).toBe(false);
  });
});

describe("C2 claudeThinkingStore", () => {
  const content = [
    { type: "thinking", thinking: "hmm", signature: "sig-abc" },
    { type: "tool_use", id: "toolu_1", name: "x", input: {} },
  ];
  it("stores and restores bound to provider+model+connection, rejects other bindings", () => {
    expect(storeClaudeThinking({ content, provider: "claude", model: "claude-sonnet-4-5-20250929", connectionId: "c1" })).toBe(true);
    const restored = restoreClaudeThinking({ toolUseIds: ["toolu_1"], provider: "claude", model: "claude-sonnet-4-5", connectionId: "c1" });
    expect(restored?.[0].blocks[0].signature).toBe("sig-abc");
    expect(restoreClaudeThinking({ toolUseIds: ["toolu_1"], provider: "claude", model: "claude-sonnet-4-5", connectionId: "other" })).toBeNull();
  });
  it("does not store a turn with unreplayable thinking or trailing thinking", () => {
    expect(storeClaudeThinking({ content: [{ type: "thinking", thinking: "x" }, { type: "tool_use", id: "t1" }], provider: "claude", model: "m", connectionId: "c1" })).toBe(false);
    expect(storeClaudeThinking({ content: [{ type: "tool_use", id: "t1" }, { type: "thinking", thinking: "x", signature: "s" }], provider: "claude", model: "m", connectionId: "c1" })).toBe(false);
  });
  it("remembers issued signatures and recognizes them per provider+model", () => {
    rememberClaudeSignatures({ content: [{ type: "thinking", signature: "zz1" }], provider: "claude", model: "claude-x" });
    expect(isKnownClaudeSignature({ signature: "zz1", provider: "claude", model: "claude-x" })).toBe(true);
    expect(isKnownClaudeSignature({ signature: "zz1", provider: "claude", model: "claude-y" })).toBe(false);
  });
  it("builds one recovery body without restored blocks on signature rejection, null otherwise", async () => {
    storeClaudeThinking({ content: [{ type: "thinking", thinking: "h", signature: "sig-abc" }, { type: "tool_use", id: "toolu_9" }], provider: "claude", model: "claude-m", connectionId: "c1" });
    const body = { model: "claude-m", messages: [{ role: "assistant", content: [{ type: "thinking", thinking: "h", signature: "sig-abc" }, { type: "tool_use", id: "toolu_9" }] }] };
    const bad = new Response('{"error":{"message":"invalid signature in thinking block"}}', { status: 400 });
    const recovered = await buildThinkingRecoveryBody(bad, body);
    expect(recovered.messages[0].content.some((b) => b.type === "thinking")).toBe(false);
    const other = new Response('{"error":{"message":"context length"}}', { status: 400 });
    expect(await buildThinkingRecoveryBody(other, body)).toBeNull();
    forgetClaudeThinking(["toolu_9"]);
  });
  it("ClaudeExecutor is a DefaultExecutor subclass for claude provider", () => {
    const ex = new ClaudeExecutor();
    expect(ex.provider).toBe("claude");
    expect(ex).toBeInstanceOf(DefaultExecutor);
  });
});

describe("C4 dpop + googleAiPlanAuth shape", () => {
  it("generates a P-256 private JWK and signs a verifiable ES256 proof with only public header members", async () => {
    const key = await generateDpopKey();
    expect(isDpopPrivateJwk(key)).toBe(true);
    const proof = await signDpopProof({ key, url: "https://oauth2.googleapis.com/token?x=1", jti: "j1", iat: 1700000000 });
    const [h, p, s] = proof.split(".");
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    expect(header.jwk.d).toBeUndefined();
    expect(header.alg).toBe("ES256");
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(claims.htu).toBe("https://oauth2.googleapis.com/token");
    expect(claims.htm).toBe("POST");
    expect(s.length).toBeGreaterThan(10);
    expect(await sha256Base64Url("code")).toMatch(/^[A-Za-z0-9_-]+$/);
  });
  it("googleAiPlanAuth exports the provider id and exchange/refresh functions (no live call)", async () => {
    const mod = await import("../../open-sse/services/googleAiPlanAuth.js");
    expect(mod.GOOGLE_AI_PLAN_PROVIDER).toBe("google-ai-plan");
    expect(typeof mod.exchangeGoogleAiPlanCode).toBe("function");
    expect(typeof mod.refreshGoogleAiPlanToken).toBe("function");
    // No refresh token: null without network.
    expect(await mod.refreshGoogleAiPlanToken({}, null)).toBeNull();
    // No DPoP key: unrecoverable without network.
    const noKey = await mod.refreshGoogleAiPlanToken({ refreshToken: "r", providerSpecificData: {} }, { warn() {} });
    expect(noKey.error).toBe("unrecoverable_refresh_error");
  });
});

describe("C3 lockReleaseProbe", () => {
  it("interval is 5 minutes and throttle blocks an immediate second probe", async () => {
    expect(LOCK_PROBE_MIN_INTERVAL_MS).toBe(5 * 60 * 1000);
    const fetchUsage = vi.fn(async () => ({ quotas: { a: { remaining: 50 } } }));
    const clearLocks = vi.fn(async () => {});
    const conn = { id: "c1", errorCode: 429, modelLock_m: new Date(Date.now() + 60000).toISOString() };
    expect((await probeAndReleaseLock(conn, { fetchUsage, clearLocks, now: 1000000 })).cleared).toBe(true);
    const second = await probeAndReleaseLock(conn, { fetchUsage, clearLocks, now: 1000000 + 1000 });
    expect(second.reason).toBe("probe-throttled");
    expect(fetchUsage).toHaveBeenCalledTimes(1);
  });
  it("401/403 locks stay firm and never probe", async () => {
    expect(isFirmAuthLock({ errorCode: 401 })).toBe(true);
    expect(isFirmAuthLock({ errorCode: 403 })).toBe(true);
    expect(isFirmAuthLock({ errorCode: 429 })).toBe(false);
    const fetchUsage = vi.fn(async () => ({ quotas: { a: { remaining: 9 } } }));
    const r = await probeAndReleaseLock({ id: "c2", errorCode: 403 }, { fetchUsage, clearLocks: vi.fn(async () => {}), now: 5000000 });
    expect(r).toEqual({ probed: false, cleared: false, reason: "firm-auth-lock" });
    expect(fetchUsage).not.toHaveBeenCalled();
  });
  it("does not clear while quota is still exhausted; clears when quota returns", async () => {
    const conn = { id: "c3", errorCode: 429 };
    const clearLocks = vi.fn(async () => {});
    const r1 = await probeAndReleaseLock(conn, { fetchUsage: async () => ({ quotas: { a: { remaining: 0 } } }), clearLocks, now: 9000000 });
    expect(r1.cleared).toBe(false);
    expect(clearLocks).not.toHaveBeenCalled();
    expect(usageShowsQuotaBack({ quotas: { a: { remaining: 0 } } })).toBe(false);
    expect(usageShowsQuotaBack({ quotas: { a: { remaining: 1 } } })).toBe(true);
    expect(usageShowsQuotaBack({ resetCredits: { availableCount: 2 } })).toBe(true);
  });
  it("buildLockReleaseUpdate nulls every modelLock and resets error state", () => {
    const u = buildLockReleaseUpdate({ modelLock_a: "x", modelLock___all: "y", other: 1 });
    expect(u.modelLock_a).toBeNull();
    expect(u.modelLock___all).toBeNull();
    expect(u.other).toBeUndefined();
    expect(u.testStatus).toBe("active");
    expect(u.errorCode).toBeNull();
  });
});
