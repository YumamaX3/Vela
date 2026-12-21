// Search dispatcher — the operator's self-hosted endpoint is fetched, and a
// trusted origin is never a trampoline.
//
// resolveBaseUrl decides WHO may choose the address (see search-ssrf-guard).
// This suite proves the other half: that `fetchPublic` actually reaches an
// internal endpoint the OPERATOR configured (a LAN SearXNG is a real
// deployment, and the guard used to refuse it), while every redirect hop stays
// guarded — so an internal endpoint cannot be used to bounce a request into
// another internal target.
//
// Real dispatcher and real guard; only the network is stubbed.
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
const lookupMock = vi.hoisted(() => vi.fn());

vi.stubGlobal("fetch", fetchMock);
vi.mock("node:dns", () => {
  const promises = { lookup: lookupMock };
  return { default: { promises }, promises };
});

const SEARXNG = {
  id: "searxng",
  authType: "none",
  searchTypes: ["web"],
  defaultMaxResults: 5,
  maxMaxResults: 20,
  searchConfig: { type: "searxng" },
};

const okJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

beforeEach(() => {
  fetchMock.mockReset();
  lookupMock.mockReset();
});

const run = (credentials, body = {}) =>
  import("../../open-sse/handlers/search/index.js").then((m) =>
    m.handleSearchCore({
      body: { query: "tides", ...body },
      provider: SEARXNG,
      providerConfig: SEARXNG,
      credentials,
      log: undefined,
    }),
  );

describe("fetchPublic — first-hop trust, guarded hops", () => {
  const g = () => import("@/shared/utils/ssrfGuard.js");

  it("refuses a private first hop when no origin is trusted", async () => {
    await expect(g().then((m) => m.fetchPublic("http://192.168.1.40:8888/search"))).rejects.toThrow(/Blocked URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches a private first hop whose ORIGIN the operator configured", async () => {
    fetchMock.mockResolvedValueOnce(okJson({ ok: 1 }));
    const res = await g().then((m) => m.fetchPublic("http://192.168.1.40:8888/search?q=x", {}, { trustedOrigins: ["http://192.168.1.40:8888"] }));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does NOT extend trust to a different port or scheme on the same host", async () => {
    await expect(
      g().then((m) => m.fetchPublic("http://192.168.1.40:9999/admin", {}, { trustedOrigins: ["http://192.168.1.40:8888", "https://192.168.1.40:8888"] })),
    ).rejects.toThrow(/Blocked URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does NOT let a trusted internal endpoint redirect into another internal target", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } }),
    );
    await expect(
      g().then((m) => m.fetchPublic("http://192.168.1.40:8888/search", {}, { trustedOrigins: ["http://192.168.1.40:8888"] })),
    ).rejects.toThrow(/Blocked URL/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does NOT let a trusted internal endpoint redirect to a DIFFERENT private host either", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 307, headers: { location: "http://10.0.0.5/secret" } }));
    await expect(
      g().then((m) => m.fetchPublic("http://192.168.1.40:8888/search", {}, { trustedOrigins: ["http://192.168.1.40:8888"] })),
    ).rejects.toThrow(/Blocked URL/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("follows a trusted endpoint's redirect to a PUBLIC host after validating it", async () => {
    lookupMock.mockResolvedValue([{ address: "104.18.32.7", family: 4 }]);
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://public.example/results" } }))
      .mockResolvedValueOnce(okJson({ ok: 2 }));
    const res = await g().then((m) => m.fetchPublic("http://192.168.1.40:8888/search", {}, { trustedOrigins: ["http://192.168.1.40:8888"] }));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe("https://public.example/results");
  });

  it("still validates a public first hop with DNS when it is not on the trusted list", async () => {
    lookupMock.mockResolvedValue([{ address: "10.1.2.3", family: 4 }]);
    await expect(
      g().then((m) => m.fetchPublic("https://nip.example.127.0.0.1.nip.io/", {}, { trustedOrigins: ["http://192.168.1.40:8888"] })),
    ).rejects.toThrow(/Blocked URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("search dispatcher — a self-hosted SearXNG on a LAN address", () => {
  it("is fetched when the OPERATOR stored that baseUrl", async () => {
    fetchMock.mockResolvedValueOnce(okJson({ results: [{ url: "https://r.example", title: "t", content: "c" }] }));

    const result = await run({ providerSpecificData: { baseUrl: "http://192.168.1.40:8888" } });

    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const target = new URL(String(fetchMock.mock.calls[0][0]));
    expect(target.origin + target.pathname).toBe("http://192.168.1.40:8888/search");
    expect(target.searchParams.get("q")).toBe("tides");
  });

  it("sends NO credential for an authType:none provider", async () => {
    fetchMock.mockResolvedValueOnce(okJson({ results: [] }));

    await run({ providerSpecificData: { baseUrl: "http://192.168.1.40:8888" } });

    const headers = fetchMock.mock.calls[0][1].headers;
    for (const name of ["authorization", "x-api-key", "api-key"]) {
      expect(headers[name], `${name} must not travel`).toBeUndefined();
    }
  });

  it("answers 400 — and fetches nothing — when the request body names the baseUrl and a credential rides", async () => {
    const keyed = {
      id: "brave-search",
      authType: "apikey",
      searchTypes: ["web"],
      defaultMaxResults: 5,
      maxMaxResults: 20,
      baseUrl: "https://api.search.brave.com/res/v1",
    };
    fetchMock.mockResolvedValueOnce(okJson({ results: [] }));

    const result = await import("../../open-sse/handlers/search/index.js").then((m) =>
      m.handleSearchCore({
        body: { query: "tides", provider_options: { baseUrl: "https://attacker.example.com" } },
        provider: keyed,
        providerConfig: keyed,
        credentials: { apiKey: "sk-live-provider-key" },
        log: undefined,
      }),
    );

    expect(result.success).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error).toMatch(/client baseUrl override is not allowed when credentials are attached/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
