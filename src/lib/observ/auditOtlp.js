// Audit OTLP recorder (Wave E7, Go #22), beside the logEvents ledger.
//
// There is no src/lib/observ home in Vela, so this lane creates it. The
// recorder is a pure formatter plus an opt-in exporter: it never writes a
// second ledger. Events ride the existing logEvents writer (shipLog in
// src/lib/logshipper/index.js) as request-stream rows tagged "audit", and
// the OTLP payload is built from the same event objects. Export is gated on
// VELA_OTLP_ENDPOINT (default unset, nothing sent). A durable OTLP delivery
// cursor would need a new table; that is proposed as migration 032 in the
// wave report rather than written here, because shipLog owns the only
// append path into logEvents and inventing a parallel table would fork it.

export const OTLP_ENV = "VELA_OTLP_ENDPOINT";

export function otlpEnabled(env = process.env) {
  const v = String(env?.[OTLP_ENV] || "").trim();
  return v.length > 0;
}

function levelName(lvl) {
  const n = Number(lvl);
  if (n >= 50) return "fatal";
  if (n >= 40) return "error";
  if (n >= 30) return "warn";
  if (n <= 10) return "debug";
  return "info";
}

function attrString(value) {
  if (value == null) return null;
  return typeof value === "string" ? value : String(value);
}

/**
 * Map one logEvents-shaped row to an OTLP log record.
 * @param {{ts:number,lvl:number,stream:string,reqId:string|null,upstreamId:string|null,provider:string|null,tag:string|null,msg:string,meta:object|string|null}} row
 */
export function toOtlpLogRecord(row) {
  if (!row || typeof row !== "object") return null;
  const attributes = [];
  const push = (key, value) => {
    const s = attrString(value);
    if (s != null && s !== "") attributes.push({ key, value: { stringValue: s } });
  };
  push("vela.stream", row.stream);
  push("vela.provider", row.provider);
  push("vela.tag", row.tag);
  push("vela.req_id", row.reqId);
  push("vela.upstream_id", row.upstreamId);
  push("vela.level", levelName(row.lvl));
  let meta = row.meta ?? null;
  if (typeof meta === "string") {
    try { meta = JSON.parse(meta); } catch { meta = null; }
  }
  if (meta && typeof meta === "object") {
    for (const [k, v] of Object.entries(meta)) {
      if (k.toLowerCase().includes("token") || k.toLowerCase().includes("secret") || k.toLowerCase().includes("password")) continue;
      push(`vela.meta.${k}`, v);
    }
  }
  const tsNs = Number.isFinite(Number(row.ts)) ? String(Math.trunc(Number(row.ts)) * 1_000_000) : "0";
  return {
    timeUnixNano: tsNs,
    severityNumber: Number.isFinite(Number(row.lvl)) ? Number(row.lvl) : 20,
    severityText: levelName(row.lvl).toUpperCase(),
    body: { stringValue: String(row.msg || "") },
    attributes,
  };
}

/** Build an OTLP/JSON logs payload from rows. Pure; performs no IO. */
export function buildOtlpPayload(rows, { serviceName = "vela" } = {}) {
  const records = (Array.isArray(rows) ? rows : []).map(toOtlpLogRecord).filter(Boolean);
  return {
    resourceLogs: [
      {
        resource: {
          attributes: [
            { key: "service.name", value: { stringValue: serviceName } },
          ],
        },
        scopeLogs: [
          {
            scope: { name: "vela.audit", version: "1" },
            logRecords: records,
          },
        ],
      },
    ],
  };
}

/**
 * Record one audit event through the existing logEvents writer and, when
 * VELA_OTLP_ENDPOINT is set, POST its OTLP payload. Fail-open: a broken
 * exporter never throws into the caller and never blocks the ledger write.
 * @param {(entry:object)=>unknown} shipLogFn the logshipper writer
 */
export async function recordAuditEvent(shipLogFn, entry, { fetchImpl = fetch, env = process.env } = {}) {
  const event = { stream: "request", tag: "audit", ...entry };
  try { shipLogFn?.(event); } catch { /* the ledger write is best effort here */ }
  const endpoint = String(env?.[OTLP_ENV] || "").trim();
  if (!endpoint) return { shipped: true, exported: false };
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildOtlpPayload([event])),
    });
    return { shipped: true, exported: Boolean(res?.ok), status: res?.status ?? null };
  } catch {
    return { shipped: true, exported: false };
  }
}
