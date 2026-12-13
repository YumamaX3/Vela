// The gate's verdict shape and the adapter's worker law.
//
// gateChat's contract is a VERDICT ({ok, response}), never a bare Response:
// the caller reads `!gate.ok` (a 400 Response's `.ok` is false, so this fires)
// then returns `gate.response`, which for a bare Response is undefined — it
// laundered `undefined` through the handler, withKeySlot and withVoyage to
// Next, which answered an unexplained 500 on a bad request
// (vela-1.2.74-repro.log, 2026-12-12). Likewise the sql.js adapter is loaded
// inside the logshipper's Worker thread, where `@/` never resolves.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

const settingsState = vi.hoisted(() => ({ current: { requireApiKey: false } }));

vi.mock("@/lib/localDb", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getSettings: async () => settingsState.current };
});

const CHAT_SRC = readFileSync("src/sse/handlers/chat.js", "utf8");
const ADAPTER_SRC = readFileSync("src/lib/db/adapters/sqljsAdapter.js", "utf8");

describe("gateChat returns a verdict, never a bare Response", () => {
  it("the invalid-JSON arm is wrapped in {ok:false, response}", () => {
    expect(CHAT_SRC).toContain(
      'return { ok: false, response: errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body") };'
    );
  });

  it("no bare errorResponse return survives in gateChat", () => {
    const gate = CHAT_SRC.slice(CHAT_SRC.indexOf("async function gateChat"), CHAT_SRC.indexOf("async function runChat"));
    const bare = gate.match(/^\s*return errorResponse\(/m);
    expect(bare).toBeNull();
  });
  it("no bare admissionErrorResponse return survives in gateChat", () => {
    const gate = CHAT_SRC.slice(CHAT_SRC.indexOf("async function gateChat"), CHAT_SRC.indexOf("async function runChat"));
    const bare = gate.match(/^\s*return admissionErrorResponse\(/m);
    expect(bare).toBeNull();
  });
  it("no bare gate.response return survives in gateChat", () => {
    const gate = CHAT_SRC.slice(CHAT_SRC.indexOf("async function gateChat"), CHAT_SRC.indexOf("async function runChat"));
    const bare = gate.match(/\breturn gate\.response;/);
    expect(bare).toBeNull();
  });

  it("handleChat guards the undefined-laundering exit", () => {
    expect(CHAT_SRC).toContain("handler produced no response");
    expect(CHAT_SRC).toContain("HTTP_STATUS.SERVER_ERROR");
  });
});

describe("behaviour: the real handler answers a waterlogged body, never undefined", () => {
  it("invalid JSON resolves to a structured 400 Response", async () => {
    const { handleChat } = await import("@/sse/handlers/chat.js");
    const req = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    const res = await handleChat(req);
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Invalid JSON body");
  });
  it("an admission refusal keeps its 400 status instead of laundering to 500", async () => {
    const { handleChat } = await import("@/sse/handlers/chat.js");
    const req = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "anthropic/claude-opus-4.6",
        messages: [{ role: "user", content: "x".repeat(5000000) }],
      }),
    });
    const res = await handleChat(req);
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("context window");
  });
  it("a key denial keeps its 401 status instead of laundering to 500", async () => {
    const { handleChat } = await import("@/sse/handlers/chat.js");
    settingsState.current = { requireApiKey: true };
    try {
      const req = new Request("http://localhost/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "openai/gpt-4o",
          messages: [{ role: "user", content: "hello" }],
        }),
      });
      const res = await handleChat(req);
      expect(res).toBeInstanceOf(Response);
      expect(res.status).toBe(401);
      expect(await res.text()).toContain("Missing API key");
    } finally {
      settingsState.current = { requireApiKey: false };
    }
  });
});

describe("the sql.js adapter carries no resolver alias (worker law)", () => {
  it("imports no `@/` specifier, so a Worker thread can load it", () => {
    const aliased = ADAPTER_SRC.match(/^import .*from "@\//m);
    expect(aliased).toBeNull();
  });

  it("declares the law beside the leg it governs", () => {
    expect(ADAPTER_SRC).toContain("WORKER ALIAS LAW");
  });
});
