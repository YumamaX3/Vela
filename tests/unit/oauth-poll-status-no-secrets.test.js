// OAuth poll-status must answer with the OUTCOME only.
//
// The browser-flow sign-ins poll `/api/oauth/<provider>/poll-status?state=…` to
// learn whether the popup finished. The route used to spread the WHOLE session
// object into its reply — and the session is the exchange's secret store: for
// zed its `codeVerifier` is the RSA private key that decrypts the access token;
// for codex and xai it is the PKCE verifier. Both real readers (OAuthModal and
// ZedAuthModal) consume nothing but `status` and `error`. A two-word question
// was being answered with the keyring.
//
// Driven through the REAL path: the loopback proxy's own /callback is what
// completes a session in place — the same event that finishes a sign-in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body, json: async () => body }) },
}));

// PLACEHOLDER sentinels shaped like secrets, so the assertions can prove the
// reply carries none of them. Not credentials.
const KEY_SENTINEL = "PLACEHOLDER-KEY-MATERIAL-zed-rsa-private-decryption-key";
const ACCESS = "PLACEHOLDER-access-token-sentinel";
const REFRESH = "PLACEHOLDER-refresh-token-sentinel";

const exchange = vi.hoisted(() => ({ tokens: vi.fn() }));
vi.mock("@/lib/oauth/providers", () => ({
  exchangeTokens: (...a) => exchange.tokens(...a),
  getProvider: vi.fn(),
  generateAuthData: vi.fn(),
  requestDeviceCode: vi.fn(),
  pollForToken: vi.fn(),
}));
vi.mock("@/models", () => ({
  createProviderConnection: vi.fn(async () => ({ id: "conn-1", email: "star@example.test" })),
}));

let server;
beforeEach(async () => {
  vi.clearAllMocks();
  server = await import("@/lib/oauth/utils/server.js");
});
afterEach(() => {
  server.stopZedProxy();
});

const poll = async (provider, state) => {
  const m = await import("@/app/api/oauth/[provider]/[action]/route.js");
  const url = `http://gateway.local/api/oauth/${provider}/poll-status${state ? `?state=${encodeURIComponent(state)}` : ""}`;
  const res = await m.GET(new Request(url), { params: Promise.resolve({ provider, action: "poll-status" }) });
  return { status: res.status, body: await res.json() };
};

// Register a session holding a key-shaped sentinel, start the real proxy, and
// land a callback on it — the production way a session reaches done / error.
async function landCallback({ ok = true, params } = {}) {
  const state = `state-${Math.random().toString(36).slice(2)}`;
  server.registerZedSession({ state, codeVerifier: KEY_SENTINEL, systemId: "sys-1" });
  const started = await server.startZedProxy(0);
  exchange.tokens.mockImplementation(async () => {
    if (!ok) throw new Error("exchange refused by zed.dev");
    return { accessToken: ACCESS, refreshToken: REFRESH, email: "star@example.test" };
  });
  const qs = params ?? new URLSearchParams({ user_id: "u-77", access_token: ACCESS });
  const cb = await fetch(`http://127.0.0.1:${started.port}/callback?${qs}`);
  await cb.text();
  return state;
}

const leaks = (body) => JSON.stringify(body).match(/PLACEHOLDER|codeVerifier|accessToken|refreshToken|idToken|userId|connectionId|email/);

describe("poll-status — a DONE reply carries the outcome, never the session", () => {
  it("replies {status:'done'} and not the key that decrypts the token", async () => {
    const state = await landCallback();

    const out = await poll("zed", state);

    expect(out.status).toBe(200);
    expect(out.body).toEqual({ status: "done" });
    expect(leaks(out.body)).toBeNull();
  });

  it("is one-shot: the terminal session is cleared, so a second poll answers unknown", async () => {
    const state = await landCallback();

    expect((await poll("zed", state)).body).toEqual({ status: "done" });
    expect((await poll("zed", state)).body).toEqual({ status: "unknown" });
  });
});

describe("poll-status — an ERROR reply keeps its message and drops the rest", () => {
  it("replies {status:'error', error} and not the secrets beside them", async () => {
    const state = await landCallback({ ok: false });

    const out = await poll("zed", state);

    expect(out.body).toEqual({ status: "error", error: "exchange refused by zed.dev" });
    expect(leaks(out.body)).toBeNull();
  });

  it("clears the errored session too", async () => {
    const state = await landCallback({ ok: false });

    await poll("zed", state);
    expect((await poll("zed", state)).body).toEqual({ status: "unknown" });
  });
});

describe("poll-status — pending and unknown shapes are unchanged", () => {
  it("replies {status:'pending'} while the sign-in is still in flight, exposing nothing", async () => {
    const state = "state-pending-1";
    server.registerZedSession({ state, codeVerifier: KEY_SENTINEL });

    const out = await poll("zed", state);

    expect(out.body).toEqual({ status: "pending" });
    expect(leaks(out.body)).toBeNull();
  });

  it("replies {status:'unknown'} for a state it never saw and does NOT disturb a live session", async () => {
    const state = "state-live-1";
    server.registerZedSession({ state, codeVerifier: KEY_SENTINEL });

    const out = await poll("zed", "state-never-registered");

    expect(out.body).toEqual({ status: "unknown" });
    expect(server.getZedSessionStatus(state)).not.toBeNull();
  });

  it("refuses a poll with no state", async () => {
    const out = await poll("zed", "");
    expect(out.status).toBe(400);
  });

  it("refuses a provider that has no polling lane", async () => {
    const out = await poll("github", "state-x");
    expect(out.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// start-proxy — app_port is a strict integer in 1..65535.
// `Number("abc")` is NaN and `Number("")` is 0; both used to reach the proxy
// start and bind a port nobody chose.
// ---------------------------------------------------------------------------
const startProxy = async (query) => {
  const m = await import("@/app/api/oauth/[provider]/[action]/route.js");
  const res = await m.GET(new Request(`http://gateway.local/api/oauth/codex/start-proxy?${query}`), {
    params: Promise.resolve({ provider: "codex", action: "start-proxy" }),
  });
  return { status: res.status, body: await res.json() };
};

describe("start-proxy — app_port must be a real port", () => {
  it.each([
    ["missing", ""],
    ["not a number", "app_port=abc"],
    ["empty", "app_port="],
    ["zero", "app_port=0"],
    ["past 65535", "app_port=65536"],
    ["six digits", "app_port=123456"],
    ["a float", "app_port=8080.5"],
    ["signed", "app_port=-1"],
    ["padded with a sign", "app_port=+8080"],
    ["hex-ish text", "app_port=0x1f90"],
  ])("refuses %s before any proxy starts", async (_label, query) => {
    const before = server.getCodexSessionStatus("probe");
    const out = await startProxy(query);
    expect(out.status).toBe(400);
    expect(out.body.error).toMatch(/app_port/);
    expect(server.getCodexSessionStatus("probe")).toBe(before);
  });

  it("starts the proxy for a valid app_port and reports success", async () => {
    const out = await startProxy("app_port=1455");
    // The codex proxy listens on its own fixed port and 302s to the app one;
    // its reply is just { success: true }.
    expect(out.status).toBe(200);
    expect(out.body.success).toBe(true);
    server.stopCodexProxy();
  });
});

// ---------------------------------------------------------------------------
// The callback proxy exchanges a session ONCE.
//
// While the first callback awaits its token, a second carrying the same state
// used to find the session still "pending" and run a duplicate exchange — a
// second connection, or an error overwriting the success. The listener is only
// closed in the first callback's `finally`, so the window is the exchange itself.
// ---------------------------------------------------------------------------
function onceRaceSuite(provider, startProxy, register, getStatus) {
  return () => {
    let proxy;

    afterEach(() => {
      proxy = null;
      server.stopCodexProxy();
      server.stopXaiProxy();
    });

    async function openWindow() {
      const state = `state-${Math.random().toString(36).slice(2)}`;
      register({ state, codeVerifier: "PLACEHOLDER-verifier-" + "v".repeat(32), redirectUri: "http://127.0.0.1:1455/callback" });
      const started = await startProxy();
      proxy = started;
      let release;
      const gate = new Promise((r) => { release = r; });
      exchange.tokens.mockImplementation(async () => {
        await gate; // hold the first exchange open until the second callback has landed
        return { accessToken: ACCESS, refreshToken: REFRESH, email: "star@example.test" };
      });
      const base = `http://127.0.0.1:${started.port ?? "FIXED"}`;
      return { state, release, base };
    }

    it("runs the exchange exactly once when two callbacks carry the same state", async () => {
      const { state, release } = await openWindow();
      const cb = (code) => `http://127.0.0.1:${provider === "xai" ? 56121 : 1455}/callback?code=${code}&state=${encodeURIComponent(state)}`;
      const first = fetch(cb("code-1")); // parks inside the exchange on the gate
      await new Promise((r) => setTimeout(r, 60));
      const second = await fetch(cb("code-2")); // lands while the first still waits
      expect(second.status).toBe(200);
      expect(await second.text()).toMatch(/already completed/);
      expect(exchange.tokens).toHaveBeenCalledTimes(1);

      release();
      const done = await first;
      expect(await done.text()).toMatch(/close this window/i);
      expect(exchange.tokens).toHaveBeenCalledTimes(1);
      expect(getStatus(state).status).toBe("done");
    });

    it("an error result stays an error — a late callback cannot flip it to success", async () => {
      const { state, release } = await openWindow();
      exchange.tokens.mockImplementation(async () => { throw new Error("token endpoint refused"); });
      const cb = `http://127.0.0.1:${provider === "xai" ? 56121 : 1455}/callback?code=code-1&state=${encodeURIComponent(state)}`;
      await (await fetch(cb)).text();
      expect(getStatus(state).status).toBe("error");
      release();
    });
  };
}

describe("codex callback proxy — a session is exchanged once", onceRaceSuite(
  "codex",
  () => server.startCodexProxy(1455),
  (s) => server.registerCodexSession(s),
  (state) => server.getCodexSessionStatus(state),
));

describe("xai callback proxy — a session is exchanged once", onceRaceSuite(
  "xai",
  () => server.startXaiProxy(1455),
  (s) => server.registerXaiSession(s),
  (state) => server.getXaiSessionStatus(state),
));
