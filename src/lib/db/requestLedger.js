// Storage Covenant W2 — the request-attempt ledger (five-current-carry §3.1).
//
// One engine-neutral module serves BOTH twins: row shape, buffered writer,
// wall-clock flusher and reader are shared; only the bound adapter and the
// upsert dialect differ. The request path never awaits a DB write — entries
// land in a bounded ring buffer and an unref'd timer flushes one upsert each.
//
// COALESCING LAW — one row per (requestId, attemptIndex):
//   • PENDING arrives first; a terminal (OK/BLOCKED/FAILED/TIMEOUT/CANCELED)
//     replaces its status but keeps the earliest createdAt.
//   • Duplicate terminals (the three 200-OK stream sites) merge into the row.
//   • The last terminal wins if a stream dies after its 200 (OK then FAILED).
//
// Callers keep their vocabulary ("200 OK", "FAILED 502", "BLOCKED 400",
// "PENDING"). The class word is parsed for terminal detection + httpStatus;
// the label is stored verbatim so W3 renders exactly what the caller said.

export const LEDGER_FLUSH_MS = 500;
export const LEDGER_MAX_BUFFERED = 1000;
export const LEDGER_MAX_WRITE_ATTEMPTS = 3;

export const LEDGER_STATUS = Object.freeze({
  PENDING: "PENDING",
  OK: "OK",
  BLOCKED: "BLOCKED",
  FAILED: "FAILED",
  TIMEOUT: "TIMEOUT",
  CANCELED: "CANCELED",
});

const TERMINAL = new Set(["OK", "BLOCKED", "FAILED", "TIMEOUT", "CANCELED"]);

export function newLedgerRequestId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Parse a caller label into { cls, httpStatus, status } — label kept verbatim. */
export function normalizeLedgerStatus(raw) {
  const label = typeof raw === "string" ? raw.trim() : "";
  const parts = label.split(/\s+/).filter(Boolean);
  const words = parts.filter((p) => /^[A-Za-z]+$/.test(p));
  const nums = parts.filter((p) => /^\d{3}$/.test(p));
  const cls = (words[0] || (nums.length ? "OK" : "PENDING")).toUpperCase();
  const code = nums.length ? Number(nums[0]) : null;
  if (!TERMINAL.has(cls)) return { cls: "PENDING", httpStatus: code, status: "PENDING" };
  return { cls, httpStatus: code, status: label || cls };
}

/** Normalize one caller entry into the buffer/row shape. */
export function normalizeLedgerEntry(entry = {}) {
  const parsed = normalizeLedgerStatus(entry.status);
  const requestId = entry.requestId || newLedgerRequestId();
  const attempt = Number.isInteger(entry.attempt) && entry.attempt >= 0 ? entry.attempt : 0;
  const httpStatus = Number.isFinite(entry.httpStatus)
    ? Number(entry.httpStatus)
    : parsed.httpStatus;
  const createdAt = entry.createdAt ? new Date(entry.createdAt).toISOString() : new Date().toISOString();
  const tokensJson = entry.tokensJson !== undefined
    ? entry.tokensJson
    : (entry.tokens ? JSON.stringify(entry.tokens) : null);
  return {
    key: `${requestId}:${attempt}`,
    requestId,
    attempt,
    provider: entry.provider ?? null,
    model: entry.model ?? null,
    status: parsed.status,
    httpStatus: httpStatus > 0 ? httpStatus : null,
    latencyMs: Number.isFinite(entry.latencyMs) ? Number(entry.latencyMs) : null,
    tokensJson: tokensJson ?? null,
    errorCode: entry.errorCode ?? null,
    createdAt,
    failures: 0,
  };
}

const TERMINAL_STATUS = (status) => status !== "PENDING";

/** Merge two buffered views of one attempt — earliest birth, latest truth. */
export function mergeLedgerEntries(prev, next) {
  if (!prev) return next;
  if (!next) return prev;
  const createdAt = [prev.createdAt, next.createdAt].filter(Boolean).sort()[0];
  const nextTerminal = TERMINAL_STATUS(next.status);
  const prevTerminal = TERMINAL_STATUS(prev.status);
  const status = nextTerminal ? next.status : (prevTerminal ? prev.status : "PENDING");
  const latencyMs = next.latencyMs ?? prev.latencyMs
    ?? (TERMINAL_STATUS(status) && createdAt ? Math.max(0, Date.now() - Date.parse(createdAt)) : null);
  return {
    ...prev,
    requestId: next.requestId ?? prev.requestId,
    attempt: next.attempt ?? prev.attempt,
    provider: next.provider ?? prev.provider,
    model: next.model ?? prev.model,
    status,
    httpStatus: next.httpStatus ?? prev.httpStatus,
    latencyMs: Number.isFinite(latencyMs) ? latencyMs : null,
    tokensJson: next.tokensJson ?? prev.tokensJson,
    errorCode: next.errorCode ?? prev.errorCode,
    createdAt,
    failures: prev.failures ?? 0,
  };
}

const LEDGER_COLUMNS =
  "id, requestId, provider, model, status, httpStatus, latencyMs, tokensJson, errorCode, createdAt";

const SQLITE_UPSERT = `INSERT INTO requestAttempts (${LEDGER_COLUMNS})
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  provider = excluded.provider,
  model = excluded.model,
  status = excluded.status,
  httpStatus = COALESCE(excluded.httpStatus, requestAttempts.httpStatus),
  latencyMs = COALESCE(excluded.latencyMs, requestAttempts.latencyMs),
  tokensJson = COALESCE(excluded.tokensJson, requestAttempts.tokensJson),
  errorCode = COALESCE(excluded.errorCode, requestAttempts.errorCode)`;

const MYSQL_UPSERT = `INSERT INTO requestAttempts (${LEDGER_COLUMNS})
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON DUPLICATE KEY UPDATE
  provider = VALUES(provider),
  model = VALUES(model),
  status = VALUES(status),
  httpStatus = COALESCE(VALUES(httpStatus), httpStatus),
  latencyMs = COALESCE(VALUES(latencyMs), latencyMs),
  tokensJson = COALESCE(VALUES(tokensJson), tokensJson),
  errorCode = COALESCE(VALUES(errorCode), errorCode)`;

const UPSERT = { sqlite: SQLITE_UPSERT, mysql: MYSQL_UPSERT };

const SELECT_RECENT = `SELECT ${LEDGER_COLUMNS} FROM requestAttempts ORDER BY createdAt DESC, id DESC LIMIT ?`;

const rowParams = (e) => [
  e.key, e.requestId, e.provider, e.model, e.status,
  e.httpStatus, e.latencyMs, e.tokensJson, e.errorCode, e.createdAt,
];

/** One buffered ledger bound to one harbor (sqlite or mysql). */
export function createRequestLedger({
  adapterProvider,
  dialect = "sqlite",
  flushMs = LEDGER_FLUSH_MS,
  maxBuffered = LEDGER_MAX_BUFFERED,
  maxWriteAttempts = LEDGER_MAX_WRITE_ATTEMPTS,
} = {}) {
  if (typeof adapterProvider !== "function") throw new Error("[requestLedger] adapterProvider is required");
  const upsertSql = UPSERT[dialect];
  if (!upsertSql) throw new Error(`[requestLedger] unknown dialect "${dialect}"`);

  const buffer = new Map();
  let timer = null;
  let inFlight = null;

  const schedule = (delay = flushMs) => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; void flush(); }, delay);
    timer.unref?.();
  };

  const requeue = (batch) => {
    for (const entry of batch) {
      buffer.set(entry.key, mergeLedgerEntries(buffer.get(entry.key), entry));
    }
  };

  function append(entry) {
    const next = normalizeLedgerEntry(entry);
    buffer.set(next.key, mergeLedgerEntries(buffer.get(next.key), next));
    if (buffer.size > maxBuffered) {
      if (timer) { clearTimeout(timer); timer = null; }
      void flush();
    } else {
      schedule();
    }
    return next.key;
  }

  async function flush() {
    if (inFlight) return inFlight;
    if (!buffer.size) return;
    const batch = [...buffer.values()];
    buffer.clear();
    inFlight = (async () => {
      let db;
      try {
        db = await adapterProvider();
      } catch {
        requeue(batch);
        return;
      }
      for (const entry of batch) {
        try {
          await db.run(upsertSql, rowParams(entry));
        } catch {
          entry.failures = (entry.failures || 0) + 1;
          if (entry.failures < maxWriteAttempts) requeue([entry]);
        }
      }
    })();
    try {
      await inFlight;
    } finally {
      inFlight = null;
    }
    if (buffer.size) schedule();
  }

  function stop() {
    if (timer) { clearTimeout(timer); timer = null; }
  }

  // flushNow is flush by another name — tests force the drain explicitly;
  // production callers keep the timer. Same promise, same determinism.
  return { append, flush, flushNow: flush, stop, size: () => buffer.size };
}

function parseTokens(tokensJson) {
  if (!tokensJson) return null;
  try { return JSON.parse(tokensJson); } catch { return null; }
}

/** Read the newest attempts, newest-first — the W3 render's store seam. */
export async function readRecentAttempts(db, limit = 100) {
  const n = Math.max(1, Math.min(1000, Number(limit) || 100));
  const rows = await db.all(SELECT_RECENT, [n]);
  return (rows || []).map((row) => ({ ...row, tokens: parseTokens(row.tokensJson) }));
}
