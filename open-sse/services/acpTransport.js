// ACP shared transport (Wave E5, Go #15/#16): one confined process lane for
// the ACP CLI providers (opencode-acp, agy-acp). Each turn spawns the CLI in
// an isolated home directory, speaks JSON-RPC over stdio, denies every host
// tool by name (the agent may only call tools the request declared), and
// kills the process at the turn deadline. A loopback MCP bridge carries the
// declared request tools back into the turn.
//
// Process confinement is the whole ballgame for this lane:
//   - env scrub: only an allowlist of variables reaches the child; secrets
//     from the gateway process env are never inherited silently.
//   - isolated home: a fresh temp HOME per turn, removed after the turn.
//   - timeout kill: SIGTERM, then SIGKILL after a grace window.
//   - deny-by-name host tools: read, write, edit, bash and friends are refused
//     at the bridge regardless of what the CLI asks for.
//
// This module owns the transport only. Provider executors that drive a full
// ACP session (initialize, session/new, session/prompt) are a separate lane:
// see the wave report for the exact remaining wiring.

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const ACP_DENIED_HOST_TOOLS = Object.freeze([
  "read_file",
  "write_file",
  "edit_file",
  "bash",
  "shell",
  "execute",
  "fs_read",
  "fs_write",
]);

const ENV_ALLOWLIST = [
  "PATH",
  "LANG",
  "LC_ALL",
  "TZ",
  "SystemRoot",
  "windir",
  "TEMP",
  "TMP",
  "USERPROFILE",
];

export function scrubEnv(source = process.env, extra = {}) {
  const out = {};
  for (const k of ENV_ALLOWLIST) {
    if (source?.[k] != null) out[k] = source[k];
  }
  return { ...out, ...extra };
}

export function isDeniedHostTool(name) {
  return ACP_DENIED_HOST_TOOLS.includes(String(name || ""));
}

/** Loopback MCP bridge: serves only the tools declared on the request. */
export function startMcpBridge(declaredTools = [], { onCall = null } = {}) {
  const tools = new Map();
  for (const t of declaredTools || []) {
    const name = t?.name || t?.function?.name;
    if (name && !isDeniedHostTool(name)) tools.set(name, t);
  }
  const server = createServer((req, res) => {
    const deny = (status, msg) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: msg }));
    };
    if (req.method !== "POST") return deny(405, "method not allowed");
    let buf = "";
    req.on("data", (d) => { buf += d; });
    req.on("end", async () => {
      let call;
      try { call = JSON.parse(buf || "{}"); } catch { return deny(400, "invalid JSON"); }
      const name = call?.params?.name || call?.name;
      if (!name) return deny(400, "missing tool name");
      if (isDeniedHostTool(name)) return deny(403, `host tool denied by name: ${name}`);
      if (!tools.has(name)) return deny(404, `undeclared tool: ${name}`);
      let result;
      try {
        result = onCall ? await onCall(name, call?.params?.arguments ?? call?.arguments ?? {}) : { ok: true };
      } catch (e) {
        return deny(502, `tool call failed: ${e?.message || "unknown"}`);
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: call?.id ?? null, result }));
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}/mcp`,
        tools: [...tools.keys()],
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

/**
 * Run one ACP turn: spawn `command` in an isolated home, feed `frames`
 * (JSON-RPC objects) on stdin, collect stdout frames until the turn ends or
 * the deadline kills the process.
 * @param {object} args.command string argv[0]
 * @param {string[]} [args.args]
 * @param {object[]} [args.frames] JSON-RPC frames to send, then stdin stays open
 * @param {string[]} [args.declaredTools] tool names the request declared
 * @param {number} [args.timeoutMs] turn deadline (default 120s)
 * @param {object} [args.envExtra] extra env entries past the scrub allowlist
 * @param {(name:string,args:object)=>Promise<unknown>} [args.onToolCall]
 * @returns {Promise<{frames:object[], raw:string, exitCode:number|null, timedOut:boolean, mcpUrl:string|null}>}
 */
export async function runAcpTurn({ command, args = [], frames = [], declaredTools = [], timeoutMs = 120_000, envExtra = {}, onToolCall = null } = {}) {
  if (!command || typeof command !== "string") throw new Error("acpTransport: command is required");
  const home = await mkdtemp(join(tmpdir(), "vela-acp-"));
  const bridge = declaredTools.length ? await startMcpBridge(declaredTools, { onCall: onToolCall }) : null;
  const env = scrubEnv(process.env, { ...envExtra, HOME: home, USERPROFILE: home });
  return await new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let raw = "";
    const child = spawn(command, args, { cwd: home, env, stdio: ["pipe", "pipe", "pipe"], shell: false });
    const kill = () => {
      try { child.kill("SIGTERM"); } catch { /* already gone */ }
      setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* already gone */ } }, 2_000).unref?.();
    };
    const timer = setTimeout(() => { timedOut = true; kill(); }, Math.max(1, timeoutMs));
    timer.unref?.();
    const finish = (outcome, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const done = async () => {
        if (bridge) await bridge.close().catch(() => {});
        await rm(home, { recursive: true, force: true }).catch(() => {});
      };
      if (outcome === "ok") { void done(); resolve(value); } else { void done(); reject(value); }
    };
    child.on("error", (err) => finish("err", err));
    child.stdout.on("data", (d) => { raw += d.toString(); });
    child.stderr.on("data", () => { /* child stderr is log noise, never transcript */ });
    child.on("close", (code) => {
      const parsed = [];
      for (const line of raw.split(/\r?\n/)) {
        const s = line.trim();
        if (!s) continue;
        try { parsed.push(JSON.parse(s)); } catch { /* non-JSON stdout lines are not frames */ }
      }
      finish("ok", { frames: parsed, raw, exitCode: code, timedOut, mcpUrl: bridge?.url ?? null });
    });
    for (const frame of frames) {
      try { child.stdin.write(JSON.stringify(frame) + "\n"); } catch { break; }
    }
    if (bridge) {
      try { child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "mcp/bridge", params: { url: bridge.url } }) + "\n"); } catch { /* socket may already be dead */ }
    }
  });
}
