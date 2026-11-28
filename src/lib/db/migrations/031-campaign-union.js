/**
 * Migration 031 — the Campaign Union (W1.5), inert until its consumers.
 *
 * Sealed plan: .omp/plans/2026-11-28-five-current-carry.md §3.6 + §5 (W1.5).
 * Provenance: .omp/plans/CAMPAIGN.md.
 *
 * ONE MIGRATION, FOUR ADDITIVE ACTS, ZERO READERS:
 *
 *  1. users — the tenant identity table. NOT authUsers: 017's credential store
 *     remains the operator's single seat, and this migration never touches it.
 *     017's ONE USER BY DESIGN decree governed that seat; the Star's 2026-11-28
 *     word supersedes its scope with tenant rows that live BESIDE it, not
 *     inside it (see .omp/plans/CAMPAIGN.md). Row shape: an `usr_` + 24-hex
 *     id, a sha256 token hash, its 8-char display prefix, an enabled flag.
 *
 *  2. apiKeys.ownerUserId / owner_enabled / maxContextTokens — nullable
 *     tenant-owner and ceiling columns. NULL is the additive default: every
 *     pre-031 key reads exactly as before (no owner, no override), and the
 *     per-request owner_enabled re-read W15 needs has its column waiting.
 *
 *  3. authSessions.audience — nullable. NULL is "operator", the only audience
 *     that existed before 031; W15 stamps 'portal' on portal rows.
 *
 *  4. requestAttempts — the durable request ledger W2 revives appendRequestLog
 *     into: one coalesced row per attempt (PENDING then terminal), joined by
 *     requestId and read newest-first through createdAt.
 *
 * INERT UNTIL CONSUMERS: no route, executor, or handler imports any of this
 * in this wave. The structure exists; nothing reads or writes it.
 *
 * ONE WARDEN: this is the campaign's only migration. Later DDL takes 032+ in
 * its own wave.
 *
 * Twin parity: every table/column/index is declared in schema.js's TABLES, so
 * fresh installs receive them through 001's mirror and the MariaDB harbor
 * heals through mysql/bootstrap.js's information_schema diff. This file exists
 * for the version-gated SQLite path (and its pre-change backup).
 *
 * ADAPTER CONTRACT (the 013 lesson): run/get/all/exec/transaction only — NO
 * raw prepare(). Column presence is probed through the adapter itself (PRAGMA
 * on SQLite), so re-application is idempotent. ADDITIVE ONLY: every statement
 * is CREATE ... IF NOT EXISTS, CREATE INDEX IF NOT EXISTS, or an ALTER guarded
 * by the column check; nothing here drops, renames, rewrites, or touches
 * authUsers.
 *
 * WHY A DOWN EXISTS (parent decision, W1.5): every act here is additive and
 * the plan's forward-only law governs the PROOF — up, re-apply no-op, fresh
 * parity — never the existence of an expressible inverse. The house pattern
 * (017/030) carries down() for expressible inverses, so this one does too:
 * the two new tables drop, and the ALTER columns drop where SQLite supports
 * DROP COLUMN (older versions leave them; a nullable column reads identically
 * to its absence — the 002/013/024/025/030 posture). MySQL DDL is soft; the
 * bootstrap diff re-heals.
 */

import { TABLES, buildCreateTableSql } from "../schema.js";

const NEW_TABLES = ["users", "requestAttempts"];

// ALTER targets — the definition comes from TABLES so the versioned chain and
// the twin cannot drift into two dialects.
const NEW_COLUMNS = [
  ["apiKeys", ["ownerUserId", "owner_enabled", "maxContextTokens"]],
  ["authSessions", ["audience"]],
];

function hasColumn(db, table, column) {
  try {
    return (db.all(`PRAGMA table_info(${table})`) || []).some((c) => c.name === column);
  } catch {
    return false;
  }
}

const up = (db) => {
  // ── 1 · the two new tables ────────────────────────────────────────────────
  for (const name of NEW_TABLES) {
    // The same emitter fresh installs use; it is CREATE TABLE IF NOT EXISTS.
    // Indexes are issued separately, also idempotently.
    db.exec(buildCreateTableSql(name, TABLES[name]));
    for (const idx of TABLES[name].indexes || []) db.exec(idx);
  }

  // ── 2 · the nullable columns on existing tables ───────────────────────────
  for (const [table, columns] of NEW_COLUMNS) {
    for (const column of columns) {
      if (hasColumn(db, table, column)) continue;
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${TABLES[table].columns[column]}`);
    }
  }
};

const down = (db) => {
  // 030's exact posture: the two new tables drop in reverse creation order;
  // the ALTER columns drop where SQLite supports DROP COLUMN (older versions
  // leave them in place — a nullable column reads exactly as its absence, the
  // documented 002/013/024/025/030 rollback path). MySQL DDL is soft; its
  // bootstrap diff re-heals on the next boot.
  for (const name of [...NEW_TABLES].reverse()) {
    db.exec(`DROP TABLE IF EXISTS ${name}`);
  }
  for (const [table, columns] of NEW_COLUMNS) {
    for (const column of [...columns].reverse()) {
      try {
        db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
      } catch {
        // Older SQLite: leave the nullable column; pre-031 reads are unchanged.
      }
    }
  }
};

export default { version: 31, name: "campaign-union", up, down };
export { up, down };
