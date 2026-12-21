// Two operator-URL doors, judged by SHAPE only.
//
//   isHttpUrl (webhooks)          armed a channel for "http://" with no host,
//                                 so every background fire failed on a URL that
//                                 was never a destination.
//   validateProxyUrl (outbound)   accepted "http://" with no host as the egress,
//                                 and dropped a rejected URL silently while the
//                                 setting read as saved.
//
// Neither door judges the HOST: an operator's webhook or proxy may point at a
// LAN address — that is their egress to choose. The SSRF guard would be the
// wrong instrument here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logMocks = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@/sse/utils/logger.js", () => ({
  error: logMocks.error,
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  request: vi.fn(),
  response: vi.fn(),
  stream: vi.fn(),
  errorLine: vi.fn(),
  line: vi.fn(),
  maskKey: vi.fn((k) => k),
  fmtThink: vi.fn(),
}));

const MANAGED_ENV = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "VELA_PROXY_MANAGED", "VELA_PROXY_URL", "VELA_NO_PROXY"];
const saved = {};
beforeEach(() => {
  for (const k of MANAGED_ENV) { saved[k] = process.env[k]; delete process.env[k]; }
  logMocks.error.mockReset();
});
afterEach(() => {
  for (const k of MANAGED_ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("isHttpUrl — a webhook needs a destination, not just a prefix", () => {
  const f = () => import("../../src/lib/webhooks.js").then((m) => m.isHttpUrl);

  it.each([
    ["https URL", "https://hooks.example.com/svc"],
    ["http on a LAN host", "http://192.168.1.40:8080/hook"],
    ["http on loopback", "http://127.0.0.1:9000/hook"],
    ["surrounding whitespace", "  https://hooks.example.com/x  "],
  ])("arms for a real %s", async (label, url) => {
    expect(await f().then((is) => is(url)), label).toBe(true);
  });

  it.each([
    ["a bare http prefix", "http://"],
    ["a bare https prefix", "https://"],
    ["whitespace only", "   "],
    ["an empty string", ""],
    ["a scheme with no host and a path", "http:///hook"],
    ["a scheme and a bare host with no slashes", "http:hook"],
    ["a scheme and one slash", "http:/hook"],
    ["only the scheme and a query", "https:?q=1"],
    ["only the scheme and a fragment", "https:#f"],
    ["a non-web scheme", "ftp://hooks.example.com"],
    ["a javascript URI", "javascript:alert(1)"],
    ["a data URI", "data:text/plain,hello"],
    ["no scheme at all", "hooks.example.com/hook"],
  ])("does NOT arm for %s", async (label, url) => {
    expect(await f().then((is) => is(url)), label).toBe(false);
  });

  it.each([[null], [undefined], [42], [{}], [["https://x"]]])("does NOT arm for a non-string %j", async (value) => {
    expect(await f().then((is) => is(value))).toBe(false);
  });
});

describe("isWebhookArmed — the channel stays dark until the URL is a destination", () => {
  it("is not armed while the stored URL is only a prefix", async () => {
    globalThis._velaSettingsMirror = { webhooks: { webhookEvents: ["error"], webhookUrl: "http://" } };
    try {
      const { isWebhookArmed } = await import("../../src/lib/webhooks.js");
      expect(isWebhookArmed("error")).toBe(false);
    } finally {
      delete globalThis._velaSettingsMirror;
    }
  });

  it("is armed for a well-formed URL", async () => {
    globalThis._velaSettingsMirror = { webhooks: { webhookEvents: ["error"], webhookUrl: "http://192.168.1.40:8080/hook" } };
    try {
      const { isWebhookArmed } = await import("../../src/lib/webhooks.js");
      expect(isWebhookArmed("error")).toBe(true);
    } finally {
      delete globalThis._velaSettingsMirror;
    }
  });
});

describe("applyOutboundProxyEnv — a proxy URL needs a host, and a refusal is never silent", () => {
  const apply = (s) => import("../../src/lib/network/outboundProxy.js").then((m) => m.applyOutboundProxyEnv(s));

  it.each([
    ["http", "http://squid.lan:3128"],
    ["https", "https://proxy.example.com:8443"],
    ["socks5", "socks5://10.0.0.4:1080"],
    ["socks5h", "socks5h://10.0.0.4:1080"],
    ["socks4", "socks4://10.0.0.4:1080"],
    ["socks4a", "socks4a://10.0.0.4:1080"],
  ])("applies a %s proxy on a LAN address — the egress is the operator's to choose", async (scheme, url) => {
    await apply({ outboundProxyEnabled: true, outboundProxyUrl: url });

    // whatever form the URL class canonicalises this scheme to
    const applied = new URL(url).href;
    expect(process.env.HTTP_PROXY).toBe(applied);
    expect(process.env.HTTPS_PROXY).toBe(applied);
    expect(process.env.ALL_PROXY).toBe(applied);
    expect(process.env.VELA_PROXY_MANAGED).toBe("1");
    expect(logMocks.error).not.toHaveBeenCalled();
  });

  it.each([
    ["a bare http prefix", "http://"],
    ["a bare socks5 prefix", "socks5://"],
    ["a non-proxy scheme", "file:///etc/passwd"],
    ["an ftp scheme", "ftp://10.0.0.1"],
    ["a javascript URI", "javascript:alert(1)"],
    ["a value with a newline", "http://squid.lan:3128\nX-Injected: 1"],
    ["a value with a backtick", "http://squid.lan:3128`whoami`"],
    ["a value with a dollar", "http://squid.lan:3128$(id)"],
    ["garbage", "not a url at all"],
  ])("refuses %s — sets NO proxy env and says so", async (label, url) => {
    await apply({ outboundProxyEnabled: true, outboundProxyUrl: url });

    for (const k of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "VELA_PROXY_URL"]) expect(process.env[k], k).toBeUndefined();
    expect(process.env.VELA_PROXY_MANAGED).toBeUndefined();
    expect(logMocks.error, label).toHaveBeenCalledTimes(1);
    expect(String(logMocks.error.mock.calls[0][1])).toMatch(/outbound proxy URL refused/);
  });

  it("masks the proxy credential in the refusal line — host and port stay recognizable, the secret does not", async () => {
    // refused for its scheme (not a proxy protocol), yet carrying a credential
    await apply({ outboundProxyEnabled: true, outboundProxyUrl: "ftp://operator:PLACEHOLDER-password@squid.lan:3128" });

    const line = String(logMocks.error.mock.calls[0][1]);
    expect(line).toContain("squid.lan:3128");
    expect(line).not.toContain("PLACEHOLDER-password");
    expect(line).not.toContain("operator:");
  });

  it("does not log a refusal when no proxy URL was given", async () => {
    await apply({ outboundProxyEnabled: true, outboundProxyUrl: "" });

    expect(logMocks.error).not.toHaveBeenCalled();
  });

  it("clears a previously managed proxy when the setting is turned off", async () => {
    await apply({ outboundProxyEnabled: true, outboundProxyUrl: "http://squid.lan:3128" });
    await apply({ outboundProxyEnabled: false });

    for (const k of MANAGED_ENV) expect(process.env[k], k).toBeUndefined();
  });

  it("does not touch externally provided env when disabled and never managed", async () => {
    process.env.HTTP_PROXY = "http://corporate:3128";
    await apply({ outboundProxyEnabled: false, outboundProxyUrl: "http://ignored:1" });

    expect(process.env.HTTP_PROXY).toBe("http://corporate:3128");
  });
});
