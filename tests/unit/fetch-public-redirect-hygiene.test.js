// fetchPublic — redirect hygiene.
//
// The guard validated every hop's TARGET but re-sent the same `init` whole, so a
// provider credential in an `x-api-key` / `Authorization` header followed a
// redirect onto a different origin, and a POST kept its body through a 303 —
// which re-played the request and leaked the body to the new target.
//
// Real guard; the network is a stub that records every hop.
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
const lookupMock = vi.hoisted(() => vi.fn());

vi.stubGlobal("fetch", fetchMock);
vi.mock("node:dns", () => {
  const promises = { lookup: lookupMock };
  return { default: { promises }, promises };
});

const PUBLIC_A = "https://api.provider-a.example";
const PUBLIC_B = "https://cdn.provider-b.example";
const redirect = (location, status = 302) => new Response(null, { status, headers: { location } });
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
const sent = (n) => fetchMock.mock.calls[n][1];
const reqHeaders = (n) => new Headers(sent(n).headers);
const PUBLIC_IP = [{ address: "104.18.32.7", family: 4 }];

let g;
beforeEach(async () => {
  fetchMock.mockReset();
  lookupMock.mockReset();
  lookupMock.mockResolvedValue(PUBLIC_IP);
  g = await import("../../src/shared/utils/ssrfGuard.js");
});

describe("a cross-origin redirect drops every credential header", () => {
  it.each([
    ["authorization", "Bearer PLACEHOLDER-token"],
    ["proxy-authorization", "Basic PLACEHOLDER"],
    ["x-api-key", "PLACEHOLDER-api-key"],
    ["cookie", "session=PLACEHOLDER"],
    ["x-subscription-token", "PLACEHOLDER-sub"],
  ])("strips %s on the hop to another origin", async (name, value) => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_B}/v2/search`)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { method: "POST", headers: { [name]: value, accept: "application/json" }, body: '{"q":"tides"}' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(reqHeaders(0).get(name)).toBe(value);
    expect(reqHeaders(1).get(name)).toBeNull();
    // an ordinary header is not a credential and still travels
    expect(reqHeaders(1).get("accept")).toBe("application/json");
  });

  it("strips all five at once when several ride together", async () => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_B}/v2/search`)).mockResolvedValueOnce(ok());
    const creds = {
      authorization: "Bearer PLACEHOLDER",
      "x-api-key": "PLACEHOLDER",
      cookie: "session=PLACEHOLDER",
      "x-subscription-token": "PLACEHOLDER",
      "proxy-authorization": "Basic PLACEHOLDER",
    };

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { headers: creds });

    const h2 = reqHeaders(1);
    for (const name of Object.keys(creds)) expect(h2.get(name), name).toBeNull();
  });

  it("keeps them across a redirect that stays on the SAME origin", async () => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_A}/v2/search`, 307)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { method: "POST", headers: { "x-api-key": "PLACEHOLDER-key" }, body: '{"q":"tides"}' });

    expect(reqHeaders(1).get("x-api-key")).toBe("PLACEHOLDER-key");
    expect(sent(1).method).toBe("POST");
    expect(sent(1).body).toBe('{"q":"tides"}');
  });

  it("a scheme change alone is a new origin", async () => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_A.replace("https", "http")}/v2/search`)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { headers: { "x-api-key": "PLACEHOLDER-key" } });

    expect(reqHeaders(1).get("x-api-key")).toBeNull();
  });

  it("a port change alone is a new origin", async () => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_A}:8443/v2/search`)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { headers: { "x-api-key": "PLACEHOLDER-key" } });

    expect(reqHeaders(1).get("x-api-key")).toBeNull();
  });

  it("does not hand back the caller's Headers object mutated", async () => {
    const headers = new Headers({ "x-api-key": "PLACEHOLDER-key" });
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_B}/v2/search`)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { headers });

    expect(new Headers(headers).get("x-api-key")).toBe("PLACEHOLDER-key");
  });
});

describe("a 301 / 302 / 303 after a POST becomes a GET with no body", () => {
  it.each([301, 302, 303])("%s drops the body, content-length and content-type even on the SAME origin", async (status) => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_A}/v2/search`, status)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "13" },
      body: '{"q":"tides"}',
    });

    expect(sent(1).method).toBe("GET");
    expect(sent(1).body).toBeUndefined();
    expect(reqHeaders(1).get("content-type")).toBeNull();
    expect(reqHeaders(1).get("content-length")).toBeNull();
  });

  it.each([307, 308])("%s (method-preserving) keeps the POST and its body on the same origin", async (status) => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_A}/v2/search`, status)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { method: "POST", body: '{"q":"tides"}', headers: { "content-type": "application/json" } });

    expect(sent(1).method).toBe("POST");
    expect(sent(1).body).toBe('{"q":"tides"}');
    expect(reqHeaders(1).get("content-type")).toBe("application/json");
  });

  it("a 303 to another origin strips the credential AND the body together", async () => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_B}/v2/search`, 303)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`, { method: "POST", headers: { "x-api-key": "PLACEHOLDER-key", "content-type": "application/json" }, body: '{"q":"tides"}' });

    expect(sent(1).method).toBe("GET");
    expect(sent(1).body).toBeUndefined();
    expect(reqHeaders(1).get("x-api-key")).toBeNull();
    expect(reqHeaders(1).get("content-type")).toBeNull();
  });

  it("a GET with no body is untouched by a 302", async () => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_A}/v2/search`, 302)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/v1/search`);

    expect(sent(1).method).toBeUndefined();
    expect(sent(1).body).toBeUndefined();
  });
});

describe("redirect chains stay guarded and bounded", () => {
  it("applies the hygiene cumulatively across several hops", async () => {
    fetchMock
      .mockResolvedValueOnce(redirect(`${PUBLIC_A}/step2`)) // same origin: credential kept
      .mockResolvedValueOnce(redirect(`${PUBLIC_B}/final`)) // cross origin: dropped here
      .mockResolvedValueOnce(redirect(`${PUBLIC_B}/last`, 307)) // same origin as B: stays dropped
      .mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/start`, { method: "POST", headers: { "x-api-key": "PLACEHOLDER-key" }, body: '{"q":1}' });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(reqHeaders(1).get("x-api-key")).toBe("PLACEHOLDER-key");
    expect(reqHeaders(2).get("x-api-key")).toBeNull();
    expect(reqHeaders(3).get("x-api-key")).toBeNull();
    expect(sent(1).body).toBeUndefined(); // the first hop was a 302 after a POST
  });

  it("every hop still carries redirect: manual (the thing that makes this guard work at all)", async () => {
    fetchMock.mockResolvedValueOnce(redirect(`${PUBLIC_B}/x`)).mockResolvedValueOnce(ok());

    await g.fetchPublic(`${PUBLIC_A}/start`, { headers: { "x-api-key": "PLACEHOLDER" } });

    expect(sent(0).redirect).toBe("manual");
    expect(sent(1).redirect).toBe("manual");
  });

  it("still refuses a redirect into a private address — hygiene is not a substitute for the SSRF check", async () => {
    fetchMock.mockResolvedValueOnce(redirect("http://192.168.1.40/admin"));

    await expect(g.fetchPublic(`${PUBLIC_A}/start`, { headers: { "x-api-key": "PLACEHOLDER" } })).rejects.toThrow(/Blocked URL/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
