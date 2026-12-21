// OAuth client credentials that carry a SECRET live in the environment, never
// in source: open-sse/config/oauthClients.js reads VELA_OAUTH_<P>_CLIENT_ID and
// VELA_OAUTH_<P>_CLIENT_SECRET and answers null when either is missing.
//
// Three laws, pinned on the real registry with the real module:
//   1. NO literal client secret survives anywhere in open-sse/ or src/ — except
//      the two documented placeholders that are the string "-".
//   2. With no env the harbor BOOTS: every public PKCE client still publishes
//      its OAuth, and only the env-backed providers lose their sign-in.
//   3. A configured pair returns exactly its provider — and no fallback exists:
//      a half-set pair (id without secret) is still off.
//
// The mutation that made this pin necessary: a guard "has a clientSecret" was
// tried first and silenced ALL 27 sign-ins, because public PKCE clients carry no
// secret at all.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const ENV_BACKED = ["antigravity", "gemini", "iflow"];
// Providers whose OAuth was published at HEAD and must be untouched by the move.
const PUBLIC_CLIENTS = ["claude", "codex", "github", "kiro", "kimi", "cline", "grok-cli", "muse", "nous", "google-ai-plan"];

function clearOauthEnv() {
  for (const k of Object.keys(process.env)) if (k.startsWith("VELA_OAUTH_")) delete process.env[k];
}

// Re-import the registry under a fresh module graph so the env is read anew.
async function loadRegistry() {
  vi.resetModules();
  return import("../../open-sse/providers/index.js");
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(js|jsx|mjs|cjs)$/.test(name)) out.push(p);
  }
  return out;
}

describe("OAuth client secrets: env-backed, never in source", () => {
  afterEach(() => { clearOauthEnv(); vi.resetModules(); });

  it("LAW 1 — no literal client secret survives in open-sse/ or src/ (placeholders excepted)", () => {
    const hits = [];
    for (const root of ["open-sse", "src"]) {
      for (const file of walk(root)) {
        const src = readFileSync(file, "utf8");
        for (const m of src.matchAll(/^\s*clientSecret:\s*"([^"]*)"/gm)) {
          if (m[1] !== "-") hits.push(`${file}`);
        }
      }
    }
    expect(hits, `literal client secrets still in source:\n${hits.join("\n")}`).toEqual([]);
  });

  it("LAW 2 — with no env the harbor boots and only the env-backed providers lose sign-in", async () => {
    clearOauthEnv();
    const { PROVIDER_OAUTH, PROVIDERS } = await loadRegistry();
    expect(Object.keys(PROVIDERS).length).toBeGreaterThan(0);
    for (const id of PUBLIC_CLIENTS) expect(PROVIDER_OAUTH[id], `${id} lost its OAuth`).toBeDefined();
    // The env-backed providers KEEP their block — its urls and refresh lead time
    // belong to the provider — and carry NO client: sign-in off, nothing else.
    for (const id of ["antigravity", "iflow"]) {
      expect(PROVIDER_OAUTH[id], `${id} lost its OAuth block`).toBeDefined();
      expect(PROVIDER_OAUTH[id].clientId, `${id} still offers sign-in`).toBeUndefined();
      expect(PROVIDER_OAUTH[id].clientSecret).toBeUndefined();
    }
    expect(PROVIDER_OAUTH.iflow.refreshLeadMs).toBe(24 * 60 * 60 * 1000);
    expect(PROVIDER_OAUTH.iflow.tokenUrl).toBe("https://iflow.cn/oauth/token");
    // gemini's credentials ride its TRANSPORT (authModes: apikey) — it never had
    // a PROVIDER_OAUTH entry, at HEAD or now. A spread of null adds no key.
    expect(PROVIDER_OAUTH.gemini).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(PROVIDERS.gemini, "clientId")).toBe(false);
    expect(PROVIDERS.gemini.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta/models");
    expect(PROVIDERS.gemini.format).toBe("gemini");
    // No entry may be undefined: the block is published only when one exists.
    for (const [id, block] of Object.entries(PROVIDER_OAUTH)) expect(block, `${id} is undefined`).toBeDefined();
  });

  it("LAW 3 — a configured pair returns exactly its provider", async () => {
    clearOauthEnv();
    process.env.VELA_OAUTH_IFLOW_CLIENT_ID = "example-id-not-a-secret";
    process.env.VELA_OAUTH_IFLOW_CLIENT_SECRET = "example-secret-not-real";
    const { PROVIDER_OAUTH, PROVIDERS } = await loadRegistry();
    expect(PROVIDER_OAUTH.iflow?.clientId).toBe("example-id-not-a-secret");
    expect(PROVIDERS.iflow.clientId).toBe("example-id-not-a-secret");
    // The other env-backed provider keeps its block and carries NO client.
    expect(PROVIDER_OAUTH.antigravity?.clientId).toBeUndefined();
    expect(PROVIDER_OAUTH.antigravity?.tokenUrl).toBeDefined();
    expect(PROVIDER_OAUTH.gemini).toBeUndefined();
  });

  it("no fallback — a half-set pair (id without secret) is still OFF", async () => {
    clearOauthEnv();
    process.env.VELA_OAUTH_IFLOW_CLIENT_ID = "example-id-not-a-secret";
    delete process.env.VELA_OAUTH_IFLOW_CLIENT_SECRET;
    const { PROVIDER_OAUTH } = await loadRegistry();
    expect(PROVIDER_OAUTH.iflow?.clientId).toBeUndefined();
    expect(PROVIDER_OAUTH.iflow?.clientSecret).toBeUndefined();
    expect(PROVIDER_OAUTH.iflow?.refreshLeadMs).toBe(24 * 60 * 60 * 1000);
  });

  it("the module answers null for an unknown or unconfigured provider", async () => {
    clearOauthEnv();
    vi.resetModules();
    const { getOauthClient, hasOauthClient, isEnvBackedOauth } = await import("../../open-sse/config/oauthClients.js");
    expect(getOauthClient("iflow")).toBeNull();
    expect(getOauthClient("claude")).toBeNull();       // public client, not env-backed
    expect(hasOauthClient("iflow")).toBe(false);
    expect(isEnvBackedOauth("claude")).toBe(false);    // the law the wounded guard broke
    for (const id of ENV_BACKED) expect(isEnvBackedOauth(id)).toBe(true);
  });

  it("the shared constants are the env door, not literals (null when unset, the pair when set)", async () => {
    clearOauthEnv();
    vi.resetModules();
    const off = await import("../../open-sse/providers/shared.js");
    expect(off.ANTIGRAVITY_OAUTH_CLIENT).toBeNull();
    expect(off.GOOGLE_OAUTH_CLIENT).toBeNull();
    process.env.VELA_OAUTH_ANTIGRAVITY_CLIENT_ID = "example-id-not-a-secret";
    process.env.VELA_OAUTH_ANTIGRAVITY_CLIENT_SECRET = "example-secret-not-real";
    vi.resetModules();
    const on = await import("../../open-sse/providers/shared.js");
    expect(on.ANTIGRAVITY_OAUTH_CLIENT).toEqual({ clientId: "example-id-not-a-secret", clientSecret: "example-secret-not-real" });
    expect(on.GOOGLE_OAUTH_CLIENT).toBeNull();
  });

  it("the publish strips a client the env never supplied — and touches nothing else", async () => {
    clearOauthEnv();
    vi.resetModules();
    const { publishableOauth } = await import("../../open-sse/providers/index.js");
    const block = { clientId: "stray-id", clientSecret: "stray-secret", tokenUrl: "https://example.test/token", refreshLeadMs: 60000 };
    const out = publishableOauth({ id: "iflow", oauth: block });
    expect(out.clientId).toBeUndefined();
    expect(out.clientSecret).toBeUndefined();
    expect(out.tokenUrl).toBe("https://example.test/token");
    expect(out.refreshLeadMs).toBe(60000);
    // A public PKCE client is not env-backed: its literal client passes through.
    expect(publishableOauth({ id: "claude", oauth: block })).toBe(block);
    // A provider with no oauth block publishes none.
    expect(publishableOauth({ id: "ollama" })).toBeUndefined();
    // With the pair configured, the env-backed provider publishes whole.
    process.env.VELA_OAUTH_IFLOW_CLIENT_ID = "example-id-not-a-secret";
    process.env.VELA_OAUTH_IFLOW_CLIENT_SECRET = "example-secret-not-real";
    vi.resetModules();
    const on = await import("../../open-sse/providers/index.js");
    expect(on.publishableOauth({ id: "iflow", oauth: block })).toBe(block);
  });
});
