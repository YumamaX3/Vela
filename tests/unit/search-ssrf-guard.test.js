// Search base-URL trust — WHO chose the address decides what is allowed.
//
// The stored provider key is sent to whatever host the search request targets.
// `providerOptions.baseUrl` arrives in the REQUEST BODY; before this guard a
// caller could point a search at their own public server and the operator's
// provider key rode along in the Authorization / x-api-key header. The SSRF
// check that stood here only ensured the attacker's host was public — which is
// exactly what an attacker's host is.
//
// The law, restated:
//   • operator-chosen address (providerSpecificData.baseUrl, registry default)
//       → trusted as-is; a LAN SearXNG is a legitimate target
//   • client-chosen address, credential attached → REFUSED
//   • client-chosen address, NO credential (authType:"none") → public http(s) only
import { describe, it, expect } from "vitest";
import { resolveBaseUrl, getProviderSetting } from "../../open-sse/handlers/search/callers.js";

const CONFIG = { id: "searxng", baseUrl: "https://searxng.example.com" };
const KEYED = { token: "sk-provider-key" };

describe("resolveBaseUrl — the operator's address is trusted", () => {
  it("uses the registry default when nothing overrides it", () => {
    expect(resolveBaseUrl(CONFIG, {})).toBe("https://searxng.example.com");
    expect(resolveBaseUrl(CONFIG, { token: "k" })).toBe("https://searxng.example.com");
  });

  it("honours a stored providerSpecificData.baseUrl even when it is a LAN or loopback address", () => {
    for (const base of ["http://192.168.1.40:8888", "http://127.0.0.1:8888", "http://searx.internal"]) {
      const params = { ...KEYED, providerSpecificData: { baseUrl: base } };
      expect(resolveBaseUrl(CONFIG, params), `should trust ${base}`).toBe(base);
    }
  });

  it("strips trailing slashes from the chosen address", () => {
    const params = { ...KEYED, providerSpecificData: { baseUrl: "http://10.0.0.9:8080///" } };
    expect(resolveBaseUrl(CONFIG, params)).toBe("http://10.0.0.9:8080");
  });

  it("refuses a non-http(s) address even when the operator stored it", () => {
    for (const base of ["file:///etc/passwd", "gopher://10.0.0.1:70", "ftp://10.0.0.1"]) {
      const params = { ...KEYED, providerSpecificData: { baseUrl: base } };
      expect(() => resolveBaseUrl(CONFIG, params), `should refuse ${base}`).toThrow(/Invalid baseUrl/);
    }
  });

  it("refuses an unparsable stored address", () => {
    const params = { ...KEYED, providerSpecificData: { baseUrl: "http://" } };
    expect(() => resolveBaseUrl(CONFIG, params)).toThrow(/Invalid baseUrl/);
  });
});

describe("resolveBaseUrl — a client-chosen address with a credential attached is refused", () => {
  it("refuses a PUBLIC client override when a token rides with the call", () => {
    const params = { ...KEYED, providerOptions: { baseUrl: "https://attacker.example.com" } };
    expect(() => resolveBaseUrl(CONFIG, params)).toThrow(/client baseUrl override is not allowed when credentials are attached/);
  });

  it("refuses a client override even when the operator ALSO stored an address", () => {
    const params = {
      ...KEYED,
      providerOptions: { baseUrl: "https://attacker.example.com" },
      providerSpecificData: { baseUrl: "http://192.168.1.40:8888" }
    };
    expect(() => resolveBaseUrl(CONFIG, params)).toThrow(/client baseUrl override is not allowed/);
  });

  it("refuses internal client overrides with the same single error", () => {
    for (const base of ["http://127.0.0.1:18999", "http://10.0.0.1", "http://192.168.1.1", "http://172.16.0.1", "http://localhost:8080", "http://169.254.169.254/latest/meta-data"]) {
      const params = { ...KEYED, providerOptions: { baseUrl: base } };
      expect(() => resolveBaseUrl(CONFIG, params), `should refuse ${base}`).toThrow(/client baseUrl override is not allowed/);
    }
  });

  it("still refuses a non-web scheme before anything else can use it", () => {
    for (const base of ["file:///etc/passwd", "gopher://127.0.0.1:70", "ftp://10.0.0.1"]) {
      expect(() => resolveBaseUrl(CONFIG, { ...KEYED, providerOptions: { baseUrl: base } }), `should refuse ${base}`).toThrow();
    }
  });
});

describe("resolveBaseUrl — a client-chosen address with NO credential", () => {
  it("allows a public https override (nothing secret travels to it)", () => {
    const params = { providerOptions: { baseUrl: "https://my-searxng.example.com" } };
    expect(resolveBaseUrl(CONFIG, params)).toBe("https://my-searxng.example.com");
  });

  it("allows a public http override", () => {
    const params = { providerOptions: { baseUrl: "http://searxng.example.net" } };
    expect(resolveBaseUrl(CONFIG, params)).toBe("http://searxng.example.net");
  });

  it.each([
    ["loopback", "http://127.0.0.1:18999"],
    ["private 10/8", "http://10.0.0.1"],
    ["private 192.168/16", "http://192.168.1.1"],
    ["private 172.16/12", "http://172.16.0.1"],
    ["localhost name", "http://localhost:8080"],
    ["cloud metadata", "http://169.254.169.254/latest/meta-data"],
  ])("still refuses a tokenless override into %s — the server would fetch it", (_label, base) => {
    expect(() => resolveBaseUrl(CONFIG, { providerOptions: { baseUrl: base } }), `should refuse ${base}`).toThrow();
  });

  it("still refuses non-web schemes", () => {
    for (const base of ["file:///etc/passwd", "gopher://127.0.0.1:70", "ftp://10.0.0.1"]) {
      expect(() => resolveBaseUrl(CONFIG, { providerOptions: { baseUrl: base } }), `should refuse ${base}`).toThrow();
    }
  });
});

describe("getProviderSetting still reads body-then-stored for non-address settings", () => {
  it("prefers the request body, falls back to stored data, and ignores blanks", () => {
    expect(getProviderSetting({ providerOptions: { cx: "a" }, providerSpecificData: { cx: "b" } }, "cx")).toBe("a");
    expect(getProviderSetting({ providerOptions: { cx: "  " }, providerSpecificData: { cx: "b" } }, "cx")).toBe("b");
    expect(getProviderSetting({}, "cx")).toBeUndefined();
  });
});
