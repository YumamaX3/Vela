// W2 — request-attempt ledger: MariaDB twin parity (opt-in, LOUD skip).
//
// The A7+ convention: VELA_TEST_MYSQL_URL points at a disposable MariaDB;
// without it this leg skips LOUDLY so silence is never mistaken for coverage.
// W2 twin law (sealed plan §3.1): this leg is MANDATORY before the W2 seal —
// an unset URL is a blocked seal, never a silent carry-gap.
import { describe, it, expect } from "vitest";
import { createRequestLedger } from "@/lib/db/requestLedger.js";

const MYSQL_URL = process.env.VELA_TEST_MYSQL_URL;
if (!MYSQL_URL) {
  console.warn(
    "[W2 SKIP LOUD] VELA_TEST_MYSQL_URL unset — request-attempt ledger parity vs real MariaDB skipped " +
    "(no silent coverage; the W2 twin law makes this leg mandatory at seal)"
  );
}

describe.skipIf(!MYSQL_URL)("W2 — request-attempt ledger vs real MariaDB (opt-in)", () => {
  it("bootstrap heals requestAttempts and the same laws hold as on sqlite", async () => {
    const { createMysqlAdapter } = await import("@/lib/db/mysql/pool.js");
    const { bootstrapMysql } = await import("@/lib/db/mysql/bootstrap.js");
    const adapter = await createMysqlAdapter(MYSQL_URL);
    try {
      // The heal path: TABLES is the only source, requestAttempts must appear.
      await bootstrapMysql(adapter);
      const healed = await adapter.all(
        "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requestAttempts'"
      );
      expect(healed.length).toBe(1);

      const tag = `w2-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      const ledger = createRequestLedger({
        adapterProvider: async () => adapter, dialect: "mysql", flushMs: 60_000,
      });
      const birth = new Date(Date.now() - 4_000).toISOString();

      ledger.append({
        requestId: `${tag}-fail`, provider: "openai", model: "gpt-x",
        status: "PENDING", createdAt: birth,
      });
      ledger.append({
        requestId: `${tag}-fail`, provider: "openai", model: "gpt-x",
        status: "FAILED 502", latencyMs: 321, errorCode: "upstream_502",
      });
      ledger.append({
        requestId: `${tag}-ok`, provider: "anthropic", model: "claude",
        status: "200 OK", httpStatus: 200,
      });
      await ledger.flushNow();
      ledger.stop();

      const rows = await adapter.all(
        "SELECT * FROM requestAttempts WHERE requestId LIKE ? ORDER BY requestId", [`${tag}%`]
      );
      expect(rows).toHaveLength(2);

      const failed = rows.find((r) => r.requestId === `${tag}-fail`);
      expect(failed.status).toBe("FAILED 502");
      expect(failed.httpStatus).toBe(502);
      expect(failed.latencyMs).toBe(321);
      expect(failed.errorCode).toBe("upstream_502");
      expect(new Date(failed.createdAt).toISOString()).toBe(birth);

      const ok = rows.find((r) => r.requestId === `${tag}-ok`);
      expect(ok.status).toBe("200 OK");
      expect(ok.httpStatus).toBe(200);

      // The ON DUPLICATE KEY UPDATE converges — re-applying the terminal is one row.
      const replay = createRequestLedger({
        adapterProvider: async () => adapter, dialect: "mysql", flushMs: 60_000,
      });
      replay.append({
        requestId: `${tag}-fail`, provider: "openai", model: "gpt-x",
        status: "FAILED 502", latencyMs: 321, errorCode: "upstream_502",
      });
      await replay.flushNow();
      replay.stop();

      const again = await adapter.all(
        "SELECT id FROM requestAttempts WHERE requestId = ?", [`${tag}-fail`]
      );
      expect(again).toHaveLength(1);
    } finally {
      await adapter.close();
    }
  }, 30000);
});
