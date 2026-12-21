// IdP test routes (/api/auth/saml/test and /api/auth/oidc/test) sit on the public
// API allow-list because an Identity Provider must post a signed assertion to
// their siblings without a dashboard session. That makes each test route's own
// gate the only thing standing between an anonymous caller and the operator's
// single-sign-on configuration.
//
// The defect: the gate returned `true` whenever settings.requireLogin === false,
// so on a no-login instance ANYONE could drive the test. oidc/test was closed as
// SRV-1; saml/test kept the same shape. These cases drive the REAL routes and
// watch what they do — a case that only read the source would pass for a route
// that keeps the bypass in a differently-spaced line.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  json: vi.fn((body, init) => ({ status: init?.status || 200, body })),
  cookieToken: vi.fn(),
  verifyToken: vi.fn(),
  settings: vi.fn(),
}));

vi.mock("next/server", () => ({ NextResponse: { json: mocks.json } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: mocks.cookieToken() }) }) }));
vi.mock("@/lib/localDb", () => ({ getSettings: mocks.settings }));
vi.mock("@/lib/auth/dashboardSession", () => ({
  verifyDashboardAuthToken: mocks.verifyToken,
  AUTH_COOKIE_NAME: "vela_auth_token",
}));
vi.mock("@/lib/auth/saml.js", () => ({ formatX509Certificate: (c) => (c ? "-----BEGIN CERTIFICATE-----" : null) }));

const DUMMY_CERT = "DUMMY-CERT";
const post = (route, body) =>
  import(route).then((m) => m.POST(new Request("http://gateway.local/api/auth/x/test", { method: "POST", body: JSON.stringify(body) })));

const samlBody = { samlEntryPoint: "https://idp.example/sso", samlIssuer: "urn:example:sp", samlCert: DUMMY_CERT };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cookieToken.mockReturnValue(undefined);
  mocks.verifyToken.mockResolvedValue(false);
  mocks.settings.mockResolvedValue({ requireLogin: false });
});

describe.each([
  ["saml", "@/app/api/auth/saml/test/route.js", samlBody],
  ["oidc", "@/app/api/auth/oidc/test/route.js", { issuerUrl: "https://idp.example", clientId: "c", clientSecret: "s" }],
])("%s/test — no anonymous access in either posture", (_name, route, body) => {
  it("refuses a caller with NO session when requireLogin is off", async () => {
    mocks.settings.mockResolvedValue({ requireLogin: false });

    const res = await post(route, body);

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/Unauthorized/i);
  });

  it("refuses a caller with NO session when requireLogin is on", async () => {
    mocks.settings.mockResolvedValue({ requireLogin: true });

    const res = await post(route, body);

    expect(res.status).toBe(401);
  });

  it("refuses a caller whose cookie holds a token that does not verify", async () => {
    mocks.settings.mockResolvedValue({ requireLogin: false });
    mocks.cookieToken.mockReturnValue("not-a-real-session");
    mocks.verifyToken.mockResolvedValue(false);

    const res = await post(route, body);

    expect(res.status).toBe(401);
  });

  it("admits a caller holding a verified dashboard session, even with requireLogin off", async () => {
    mocks.settings.mockResolvedValue({ requireLogin: false });
    mocks.cookieToken.mockReturnValue("good-session");
    mocks.verifyToken.mockResolvedValue(true);

    const res = await post(route, body);

    expect(res.status).not.toBe(401);
    expect(mocks.verifyToken).toHaveBeenCalledWith("good-session");
  });

  it("never lets the login posture alone open the route", async () => {
    // The bypass, if it ever returns, reads the setting and short-circuits BEFORE
    // consulting the session verifier. So on an anonymous call the verifier must
    // have been asked — a gate that skips it has relied on the flag.
    mocks.settings.mockResolvedValue({ requireLogin: false });

    await post(route, body);

    expect(mocks.verifyToken).toHaveBeenCalled();
  });
});

describe("saml/test — a verified operator still gets the real verdict", () => {
  const route = "@/app/api/auth/saml/test/route.js";

  beforeEach(() => {
    mocks.verifyToken.mockResolvedValue(true);
    mocks.cookieToken.mockReturnValue("good-session");
  });

  it("reports a complete configuration as verified", async () => {
    const res = await post(route, samlBody);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, certValid: true, samlIssuer: "urn:example:sp" });
    expect(res.body.acsUrl).toBe("http://gateway.local/api/auth/saml/acs");
  });

  it("refuses a config with no entry point", async () => {
    const res = await post(route, { ...samlBody, samlEntryPoint: "" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/samlEntryPoint/);
  });

  it("refuses a certificate that does not parse", async () => {
    const res = await post(route, { ...samlBody, samlCert: "" });

    expect(res.status).toBe(400);
  });
});
