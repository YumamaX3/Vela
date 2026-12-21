// suggested-models SSRF — the route takes a caller-supplied ?url= and rides the
// read arm, which passes without a credential wherever requireLogin is off. An
// unguarded fetch there is an anonymous probe into the metadata endpoint,
// loopback, or any internal host, with the JSON body handed back filtered.
//
// These cases drive the REAL guard and the REAL handler; only the network is
// stubbed. A case that only grepped the source for `fetchPublic` would pass for a
// route that imports the guard and never calls it.
import { beforeEach, describe, it, expect, vi } from "vitest";

const fetchMock = vi.fn();
// One named handle: a vi.fn() written INSIDE the factory would be minted fresh
// on every import, so a per-case `mockResolvedValueOnce` would land on a
// function the guard never calls.
const lookupMock = vi.hoisted(() => vi.fn());

vi.stubGlobal("fetch", fetchMock);

// The guard does `import dns from "node:dns"` then `dns.promises.lookup`; keep
// resolution off the wire. Both spellings hand back the SAME promises object.
vi.mock("node:dns", () => {
  const promises = { lookup: lookupMock };
  return { default: { promises }, promises };
});

const call = (url, type = "opencode-free") =>
  import("@/app/api/providers/suggested-models/route.js").then((m) =>
    m.GET(new Request(`http://gateway.local/api/providers/suggested-models?url=${encodeURIComponent(url)}&type=${type}`)),
  );

const status = async (res) => ({ status: res.status, body: await res.json() });

beforeEach(() => {
  fetchMock.mockReset();
  lookupMock.mockReset();
});

// fetch stays stubbed for the whole file: unstubbing per test would hand every
// later case a fetch that is not the spy.
describe("suggested-models — a refused target never reaches the network", () => {
  it.each([
    ["cloud metadata", "http://169.254.169.254/latest/meta-data/"],
    ["metadata over https", "https://169.254.169.254/computeMetadata/v1/"],
    ["loopback", "http://127.0.0.1:32060/api/settings"],
    ["localhost name", "http://localhost/api/keys"],
    ["private 10/8", "http://10.0.0.5/"],
    ["private 192.168/16", "http://192.168.1.1/admin"],
    ["private 172.16/12", "http://172.16.0.1/"],
    ["CGNAT 100.64/10", "http://100.64.0.1/"],
    ["IPv6 loopback", "http://[::1]/"],
    ["IPv4-mapped IPv6 loopback", "http://[::ffff:127.0.0.1]/"],
    ["internal suffix", "http://db.internal/"],
    ["a non-web scheme", "file:///etc/passwd"],
    ["gopher", "gopher://127.0.0.1:6379/_INFO"],
  ])("refuses %s before any fetch", async (_label, url) => {
    const out = await status(await call(url));
    expect(out.status).toBe(400);
    expect(out.body.error).toMatch(/public host|http or https/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an unparsable url without fetching", async () => {
    const out = await status(await call("http://[:::not-a-host"));
    expect(out.status).toBe(400);
    expect(out.body.error).toBe("Invalid url");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("suggested-models — a public host is fetched and filtered as before", () => {
  it("fetches once, with manual redirects, and returns only matching models", async () => {
        lookupMock.mockResolvedValueOnce([{ address: "104.18.32.7", family: 4 }]);
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: "big-pickle", name: "Big Pickle" },
            { id: "gpt-5", name: "GPT-5" },
            { id: "mimo-v2-free", name: "MiMo" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const out = await status(await call("https://api.public.example/v1/models"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.public.example/v1/models");
    // redirect: "manual" is what keeps a validated hop from 30x-ing inward unseen
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
    expect(out.status).toBe(200);
    expect(out.body.data).toEqual([
      { id: "big-pickle", name: "big-pickle" },
      { id: "mimo-v2-free", name: "mimo-v2-free" },
    ]);
  });

  it("refuses a public host whose DNS answers with a private address", async () => {
        lookupMock.mockResolvedValueOnce([{ address: "10.1.2.3", family: 4 }]);

    const out = await status(await call("https://nip.example.127.0.0.1.nip.io/v1/models"));

    expect(out.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not follow a redirect into a private address", async () => {
        lookupMock
      .mockResolvedValueOnce([{ address: "104.18.32.7", family: 4 }])
      .mockResolvedValueOnce([{ address: "104.18.32.7", family: 4 }]);
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "http://192.168.0.9/v1/models" } }),
    );

    const out = await status(await call("https://api.public.example/v1/models"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out.status).toBe(400);
    expect(out.body.error).toMatch(/public host/);
  });

  it("keeps the empty list for an upstream that is merely unreachable", async () => {
        lookupMock.mockResolvedValueOnce([{ address: "104.18.32.7", family: 4 }]);
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const out = await status(await call("https://down.public.example/v1/models"));

    expect(out).toEqual({ status: 200, body: { data: [] } });
  });
});
