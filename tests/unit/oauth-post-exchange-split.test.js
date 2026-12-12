// The device-flow postExchange seam must be fatal ONLY where a provider's
// mapTokens needs the exchange result. muse mints its credential there;
// windsurf/zed/trae only enrich identity from `extra?.…` and must survive a flap.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/oauth/utils/pkce.js", () => ({ generatePKCE: vi.fn() }));
vi.mock("@/lib/oauth/providerHelpers.js", () => ({
  extractCodexAccountInfo: vi.fn(() => ({})),
  fetchKiroProfileArn: vi.fn(async () => null),
  extractEmailFromAccessToken: vi.fn(() => null),
  extractDisplayNameFromAccessToken: vi.fn(() => null),
}));

const { pollForToken, getProvider } = await import("@/lib/oauth/providers/index.js");

function providerWith(mapTokens) {
  return {
    flowType: "device_code",
    pollToken: async () => ({ ok: true, data: { access_token: "at-123", refresh_token: "rt" } }),
    postExchange: async () => {
      throw new Error("network flap");
    },
    mapTokens,
  };
}

describe("device-flow postExchange split", () => {
  const original = {};

  beforeEach(() => {
    for (const name of ["grok-cli", "muse"]) {
      const p = getProvider(name);
      original[name] = { pollToken: p.pollToken, postExchange: p.postExchange, mapTokens: p.mapTokens };
    }
  });

  afterEach(() => {
    for (const [name, saved] of Object.entries(original)) Object.assign(getProvider(name), saved);
  });

  it("a flap in a null-tolerating provider keeps the login (best-effort)", async () => {
    const p = providerWith((tokens, extra) => ({ accessToken: tokens.access_token, email: extra?.userInfo?.email }));
    Object.assign(getProvider("grok-cli"), p);
    const r = await pollForToken("grok-cli", "dc", undefined, {});
    expect(r.success).toBe(true);
    expect(r.tokens.accessToken).toBe("at-123");
  });

  it("a flap in a provider that declares postExchangeRequired is fatal", async () => {
    const p = providerWith((tokens, extra) => ({ accessToken: extra?.key?.api_key }));
    Object.assign(getProvider("muse"), p);
    const r = await pollForToken("muse", "dc", undefined, {});
    expect(r.success).toBe(false);
    expect(r.fatal).toBe(true);
    expect(r.error).toBe("exchange_failed");
  });

  it("grok-cli on disk opts out of fatal", () => {
    expect(getProvider("grok-cli").postExchangeBestEffort).toBe(true);
  });

  it("credential-bearing providers stay fatal by default", () => {
    for (const name of ["github", "nous"]) {
      expect(getProvider(name)?.postExchangeBestEffort ?? false).toBe(false);
    }
  });
});
