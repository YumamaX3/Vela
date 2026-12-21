// Executors are module-load singletons — `getExecutor()` returns one instance
// per provider for the life of the process. A per-request value kept on `this`
// is therefore shared by every concurrent request, and two of them cross.
//
// The Codex executor kept two such fields: `_isCompact` (which endpoint a request
// dials) and `_currentSessionId` (the `session_id` header and `prompt_cache_key`).
// With two requests in flight, a compaction request could be dialled as a normal
// one, and a session id attributed to the wrong conversation — a prompt-cache
// poison rather than a crash. Worse: the base runs buildUrl BEFORE transformRequest,
// so the compaction flag was read from the PREVIOUS request on every call but the
// first. Nothing is kept between calls now — the context rides as a call-local.
//
// These cases interleave two requests on ONE real executor and assert each keeps
// its own route and its own session.
import { describe, expect, it } from "vitest";
import { CodexExecutor } from "../../open-sse/executors/codex.js";

const creds = (connectionId, extra = {}) => ({
  accessToken: "PLACEHOLDER-token",
  connectionId,
  providerSpecificData: extra,
});

// A client conversation rides in body.session_id (also metadata.user_id,
// conversation_id, prompt_cache_key) and OUTRANKS the workspace in the resolver
// (`extractClientSessionId` → assistant text → workspace → connection). Two
// requests on one account therefore differ only by that client session.
const bodyFor = (sessionKey, { compact = false, promptCacheKey } = {}) => ({
  model: "gpt-5.3-codex",
  session_id: sessionKey ? `sess-${sessionKey}` : undefined,
  input: [{ type: "message", role: "user", content: [{ type: "input_text", text: `conversation ${sessionKey}` }] }],
  ...(compact ? { _compact: true } : {}),
  ...(promptCacheKey ? { prompt_cache_key: promptCacheKey } : {}),
});

const routeFor = (ex, body, c) => ex.buildUrl("gpt-5.3-codex", true, 0, c, { rawBody: body });
const sessionHeaderFor = (ex, body, c) => ex.buildHeaders(c, true, "https://x", "gpt-5.3-codex", body).session_id;

describe("codex executor — each request keeps its own route", () => {
  it("a compaction request dials /compact and a normal one does not, on the SAME instance", () => {
    const ex = new CodexExecutor();
    const compactUrl = routeFor(ex, bodyFor("a", { compact: true }), creds("c1", { workspaceId: "ws-shared" }));
    const normalUrl = routeFor(ex, bodyFor("b"), creds("c1", { workspaceId: "ws-shared" }));

    expect(compactUrl).toMatch(/\/compact$/);
    expect(normalUrl).not.toMatch(/\/compact$/);
  });

  it("interleaved: A(compact) then B(normal) then A's route is read again — A is still compact", () => {
    const ex = new CodexExecutor();
    const a = bodyFor("a", { compact: true });
    const b = bodyFor("b");

    expect(routeFor(ex, a, creds("c1", { workspaceId: "ws-shared" }))).toMatch(/\/compact$/);
    expect(routeFor(ex, b, creds("c1", { workspaceId: "ws-shared" }))).not.toMatch(/\/compact$/);
    // the FIRST request's route, re-derived after another request came and went
    expect(routeFor(ex, a, creds("c1", { workspaceId: "ws-shared" }))).toMatch(/\/compact$/);
  });

  it("a normal request that follows a compaction request is NOT dialled as /compact (the stale-read wound)", () => {
    const ex = new CodexExecutor();
    routeFor(ex, bodyFor("a", { compact: true }), creds("c1", { workspaceId: "ws-shared" }));

    expect(routeFor(ex, bodyFor("b"), creds("c1", { workspaceId: "ws-shared" }))).not.toMatch(/\/compact$/);
  });

  it("the executor keeps no per-request field on itself", () => {
    const ex = new CodexExecutor();
    routeFor(ex, bodyFor("a", { compact: true }), creds("c1", { workspaceId: "ws-shared" }));
    sessionHeaderFor(ex, bodyFor("a"), creds("c1", { workspaceId: "ws-shared" }));

    expect(Object.keys(ex).filter((k) => /^_/.test(k))).toEqual([]);
  });
});

describe("codex executor — each request keeps its own session", () => {
  it("two different conversations on one instance get different session ids", () => {
    const ex = new CodexExecutor();
    const s1 = sessionHeaderFor(ex, bodyFor("conv-one"), creds("c1"));
    const s2 = sessionHeaderFor(ex, bodyFor("conv-two"), creds("c1"));

    expect(s1).toBeTruthy();
    expect(s2).toBeTruthy();
    expect(s1).not.toBe(s2);
  });

  it("interleaved: A's session is unchanged after B's was resolved on the same instance", () => {
    const ex = new CodexExecutor();
    const a = bodyFor("conv-a");
    const b = bodyFor("conv-b");

    const aBefore = sessionHeaderFor(ex, a, creds("c1"));
    sessionHeaderFor(ex, b, creds("c1"));
    const aAfter = sessionHeaderFor(ex, a, creds("c1"));

    expect(aAfter).toBe(aBefore);
    expect(aAfter).not.toBe(sessionHeaderFor(ex, b, creds("c1")));
  });

  it("with no session anywhere: a STABLE id derived from the connection — never the raw id on the wire", () => {
    const ex = new CodexExecutor();
    const bare = { model: "gpt-5.3-codex", input: [{ type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] }] };

    const first = sessionHeaderFor(ex, bare, creds("conn-42"));
    expect(first).toBe(sessionHeaderFor(ex, bare, creds("conn-42"))); // stable across calls
    expect(first).not.toBe("conn-42"); // derived, not the raw connection id
    expect(first).not.toBe(sessionHeaderFor(ex, bare, creds("conn-43"))); // per connection
    // With no connection at all the resolver MINTS a session rather than
    // answering "default" — an unbound request still gets its own identity.
    expect(sessionHeaderFor(ex, bare, { accessToken: "PLACEHOLDER" })).not.toBe("default");
  });

  it("prompt_cache_key equals the session_id header when the caller set neither", () => {
    const ex = new CodexExecutor();
    const body = bodyFor("conv-cache");

    const header = sessionHeaderFor(ex, body, creds("c1"));
    const transformed = ex.transformRequest("gpt-5.3-codex", body, true, creds("c1"));

    expect(transformed.prompt_cache_key).toBe(header);
  });

  it("a caller-supplied prompt_cache_key is never overwritten", () => {
    const ex = new CodexExecutor();
    const body = bodyFor("conv-x", { promptCacheKey: "caller-chosen" });

    const transformed = ex.transformRequest("gpt-5.3-codex", body, true, creds("c1"));

    expect(transformed.prompt_cache_key).toBe("caller-chosen");
  });

  it("the compaction flag never travels upstream", () => {
    const ex = new CodexExecutor();
    const transformed = ex.transformRequest("gpt-5.3-codex", bodyFor("conv-c", { compact: true }), true, creds("c1"));

    expect("_compact" in transformed).toBe(false);
  });
});
