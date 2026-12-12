// The gate's verdict shape and the adapter's worker law.
//
// gateChat's contract is a VERDICT ({ok, response}), never a bare Response:
// the caller reads `!gate.ok` then returns `gate.response`, and a bare
// Response's `.response` is undefined — so it laundered `undefined` through
// the handler, withKeySlot and withVoyage to Next, which answered an
// unexplained 500 on a bad request
// (vela-1.2.74-repro.log, 2026-12-12). Likewise the sql.js adapter is loaded
// inside the logshipper's Worker thread, where `@/` never resolves.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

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

  it("handleChat guards the undefined-laundering exit", () => {
    expect(CHAT_SRC).toContain("handler produced no response");
    expect(CHAT_SRC).toContain("HTTP_STATUS.SERVER_ERROR");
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
