// ⚠️ AGENT/DEV: Bump this by +1 EVERY TIME you change the schema below
// (add/remove/alter a table, column, or index in TABLES). It drives the
// pre-change safety backup in migrate.js: when the stored version is lower,
// one lightweight DB backup is taken before applying schema changes. Forgetting
// to bump only skips that backup — it does NOT break the additive auto-sync.
export const SCHEMA_VERSION = 31;

export const PRAGMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA mmap_size = 30000000;
PRAGMA cache_size = -64000;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
`;

// Declarative current schema. Used by syncSchemaFromTables() to
// auto-add missing tables/columns/indexes after versioned migrations.
// For destructive changes (drop/rename/type-change), write a migration file.
export const TABLES = {
  _meta: {
    columns: {
      key: "TEXT PRIMARY KEY",
      value: "TEXT NOT NULL",
    },
  },
  settings: {
    columns: {
      id: "INTEGER PRIMARY KEY CHECK (id = 1)",
      data: "TEXT NOT NULL",
    },
  },
  providerConnections: {
    columns: {
      id: "TEXT PRIMARY KEY",
      provider: "TEXT NOT NULL",
      authType: "TEXT NOT NULL",
      name: "TEXT",
      email: "TEXT",
      priority: "INTEGER",
      isActive: "INTEGER DEFAULT 1",
      data: "TEXT NOT NULL",
      // Migration 021 — envelope-sealed credential slots. Empty means the row
      // is either unsealed (plaintext install) or has no credential for that
      // slot; the vault helpers treat both the same on read.
      secretWrappedDEK: "TEXT NOT NULL DEFAULT ''",
      secretCiphertext: "TEXT NOT NULL DEFAULT ''",
      tokenWrappedDEK: "TEXT NOT NULL DEFAULT ''",
      tokenCiphertext: "TEXT NOT NULL DEFAULT ''",
      refreshWrappedDEK: "TEXT NOT NULL DEFAULT ''",
      refreshCiphertext: "TEXT NOT NULL DEFAULT ''",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pc_provider ON providerConnections(provider)",
      "CREATE INDEX IF NOT EXISTS idx_pc_provider_active ON providerConnections(provider, isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pc_priority ON providerConnections(provider, priority)",
    ],
  },
  providerNodes: {
    columns: {
      id: "TEXT PRIMARY KEY",
      type: "TEXT",
      name: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_pn_type ON providerNodes(type)"],
  },
  proxyPools: {
    columns: {
      id: "TEXT PRIMARY KEY",
      isActive: "INTEGER DEFAULT 1",
      testStatus: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pp_active ON proxyPools(isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pp_status ON proxyPools(testStatus)",
    ],
  },
  apiKeys: {
    columns: {
      id: "TEXT PRIMARY KEY",
      key: "TEXT UNIQUE NOT NULL",
      name: "TEXT",
      machineId: "TEXT",
      isActive: "INTEGER DEFAULT 1",
      createdAt: "TEXT NOT NULL",
      // Governance columns (migration 002; mirrored here for fresh installs + auto-sync)
      keyVersion: "TEXT",
      keyHash: "TEXT",
      keyPrefix: "TEXT",
      description: "TEXT",
      allowedModels: "TEXT",
      // Per-key ACL (migration 013; mirrored here for fresh installs + auto-sync)
      allowedKinds: "TEXT",
      allowedProviders: "TEXT",
      allowedCombos: "TEXT",
      isInternal: "INTEGER DEFAULT 0",
      deletedAt: "TEXT",
      expiresAt: "TEXT",
      lastUsedAt: "TEXT",
      rotatedFrom: "TEXT",
      rotationPrevHash: "TEXT",
      rotationPrevKeyId: "TEXT",
      rotationGraceUntil: "TEXT",
      tokenBudgetDaily: "INTEGER",
      spendCapDailyCents: "INTEGER",
      budgetScope: "TEXT",
      rateLimitRpm: "INTEGER",
      // Five-dimension per-key rate limits (migration 025). All nullable —
      // NULL is the additive default, and NULL/0 both mean "this dimension is
      // unlimited" (the gate fails open on a missing ceiling).
      rateLimitTpm: "INTEGER",
      rateLimitRph: "INTEGER",
      rateLimitRpd: "INTEGER",
      maxConcurrentRequests: "INTEGER",
      ipAllowlist: "TEXT",
      // Free-form key category (migration 003; mirrored here for fresh installs + auto-sync)
      category: "TEXT",
      // Plans (migration 023) — the template this key inherits defaults from.
      planId: "TEXT",
      // Per-key access (migration 024) — the restricted switch and its allow
      // list, read through the shared fail-closed builder.
      accessRestricted: "INTEGER DEFAULT 0",
      accessAllow: "TEXT",
      // Tenant ownership (migration 031, campaign union — inert until W15).
      // Nullable by law: NULL is an operator-owned key, exactly the pre-031
      // reading. owner_enabled is the per-request owner re-read's column;
      // maxContextTokens is the per-key ceiling override (NULL = none).
      ownerUserId: "TEXT",
      owner_enabled: "INTEGER",
      maxContextTokens: "INTEGER",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_ak_key ON apiKeys(key)",
      // UNIQUE lives in the index list too (self-healing via auto-sync);
      // migration 002 creates it on the upgrade path where auto-sync strips UNIQUE
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_ak_key_hash ON apiKeys(keyHash)",
      // Migration 003's partial index — declared here so auto-sync can heal it
      // if it is ever dropped (plain TEXT column in TABLES cannot carry WHERE).
      "CREATE INDEX IF NOT EXISTS idx_ak_category ON apiKeys(category) WHERE category IS NOT NULL",
    ],
  },
  plans: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT NOT NULL",
      description: "TEXT",
      limitTokens: "INTEGER",
      spendCapCents: "INTEGER",
      rpmLimit: "INTEGER",
      period: "TEXT NOT NULL DEFAULT 'monthly'",
      allowedModels: "TEXT",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_name ON plans(name)",
    ],
  },
  combos: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT UNIQUE NOT NULL",
      kind: "TEXT",
      models: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_combo_name ON combos(name)"],
  },
  kv: {
    columns: {
      scope: "TEXT NOT NULL",
      key: "TEXT NOT NULL",
      value: "TEXT NOT NULL",
    },
    primaryKey: "PRIMARY KEY (scope, key)",
    indexes: ["CREATE INDEX IF NOT EXISTS idx_kv_scope ON kv(scope)"],
  },
  usageHistory: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      timestamp: "TEXT NOT NULL",
      // Dedupe columns (migration 004): NOT NULL DEFAULT '' — '' is the
      // normalized form of "unset" so the UNIQUE dedupe index treats absent
      // values identically in SQLite and MySQL (NULLs are DISTINCT in UNIQUE
      // indexes). Fresh installs get the constraint here; upgraded DBs keep
      // nullable columns (auto-sync never alters columns) — migration 004
      // backfilled NULL→'' and writers write '' from A5 onward.
      provider: "TEXT NOT NULL DEFAULT ''",
      model: "TEXT NOT NULL DEFAULT ''",
      connectionId: "TEXT NOT NULL DEFAULT ''",
      apiKey: "TEXT", // legacy plaintext column — masked-only from W1, NULLed by migration 002
      keyId: "TEXT NOT NULL DEFAULT ''",
      keyPrefix: "TEXT",
      endpoint: "TEXT",
      promptTokens: "INTEGER DEFAULT 0",
      completionTokens: "INTEGER DEFAULT 0",
      cost: "REAL DEFAULT 0",
      status: "TEXT",
      tokens: "TEXT",
      meta: "TEXT",
      // Usage Observatory migration 008 — telemetry columns. NULL means
      // pre-instrumentation (never 0-faked); statusClass is the normalized,
      // indexable slug from src/lib/usageStatus.js ('' = unknown).
      latencyMs: "INTEGER",
      ttftMs: "INTEGER",
      httpStatus: "INTEGER",
      statusClass: "TEXT DEFAULT ''",
      // Migration 015 — combo attribution. The requested combo name when the
      // request arrived via a combo (member + judge rows carry it); NULL for
      // direct provider/model requests. NULL is safe here — combo is never
      // part of the uq_uh_dedupe identity. Declared so auto-sync + the mysql
      // bootstrap diff heal the column on fresh installs and the twin.
      combo: "TEXT",
      // Migration 018 — the log pipeline's join keys. `reqId` is the gateway's
      // own request id (one per inbound request, across every fallback hop);
      // `upstreamId` is the provider's own id for the SPECIFIC upstream call
      // that produced this row, so a multi-hop request keeps one thread per
      // hop instead of collapsing into one. Both are NULL on rows written
      // before this migration — NULL meaning "pre-instrumentation", never a
      // 0-faked empty string.
      //
      // NOT IN THE DEDUPE IDENTITY. uq_uh_dedupe below is UNTOUCHED by this
      // migration, and that restraint is the design: a dedupe identity is a
      // claim that two rows are the same usage EVENT, and a request id is not
      // part of that claim. Folding it in would let a legitimate retry write a
      // second row where the ledger expects one — a silent double-count of
      // tokens and cost, which is the one thing this table must never do.
      reqId: "TEXT",
      upstreamId: "TEXT",
      // Migration 030 (Proxy Console Separation W2a) — the request→pool wire.
      // NULL is "unattributed" (every pre-030 row; local/no-proxy requests) and
      // the analytics seam EXCLUDES it rather than folding it into a '' bucket.
      // Deliberately NOT "DEFAULT ''" — see migration 030's header. Declared so
      // auto-sync + the mysql bootstrap diff heal the column on fresh installs
      // and the twin.
      poolId: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_uh_ts ON usageHistory(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_uh_provider ON usageHistory(provider)",
      "CREATE INDEX IF NOT EXISTS idx_uh_model ON usageHistory(model)",
      "CREATE INDEX IF NOT EXISTS idx_uh_conn ON usageHistory(connectionId)",
      "CREATE INDEX IF NOT EXISTS idx_uh_keyId ON usageHistory(keyId)",
      // Migration 008's Observatory composites — mirror of the migration's
      // CREATE INDEX set so auto-sync heals them if ever dropped (the m004
      // uq_uh_dedupe precedent below).
      "CREATE INDEX IF NOT EXISTS idx_uh_ts_provider ON usageHistory(timestamp, provider)",
      "CREATE INDEX IF NOT EXISTS idx_uh_ts_keyId ON usageHistory(timestamp, keyId)",
      "CREATE INDEX IF NOT EXISTS idx_uh_ts_status ON usageHistory(timestamp, statusClass)",
      "CREATE INDEX IF NOT EXISTS idx_uh_ts_latency ON usageHistory(timestamp, latencyMs)",
      // Migration 015 — the per-combo aggregation path (combos page usage
      // sparklines + totals query combo within a time window).
      "CREATE INDEX IF NOT EXISTS idx_uh_combo ON usageHistory(combo, timestamp DESC)",
      // Migration 004's dedupe identity — declared here so auto-sync heals it
      // if it is ever dropped (mirrors the uq_ak_key_hash pattern in apiKeys).
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_uh_dedupe ON usageHistory(timestamp, provider, model, connectionId, keyId, promptTokens, completionTokens)",
      // Migration 018 — the log pipeline's two join paths: a usage row to the
      // request's logEvents thread, and a usage row to one specific upstream
      // call within it.
      "CREATE INDEX IF NOT EXISTS idx_uh_reqId ON usageHistory(reqId)",
      "CREATE INDEX IF NOT EXISTS idx_uh_upstreamId ON usageHistory(upstreamId)",
      // Migration 030 — the analytics scan (poolId + window) and the per-pool
      // equality lookups.
      "CREATE INDEX IF NOT EXISTS idx_uh_poolId ON usageHistory(poolId)",
      "CREATE INDEX IF NOT EXISTS idx_uh_pool_ts ON usageHistory(poolId, timestamp)",
    ],
  },
  usageDaily: {
    columns: {
      dateKey: "TEXT PRIMARY KEY",
      data: "TEXT NOT NULL",
    },
  },
  // Usage Observatory W4-A (migration 009) — saved compass views. `params`
  // is the full compass query string (tab + every facet); applying a view
  // is a plain `router.replace("?" + params)`. UNIQUE(name) lets the API
  // upsert; idx_uv_created serves the newest-first list. Declared here so
  // the mysql twin's additive TABLES diff and the backup drill both see it.
  usageViews: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      name: "TEXT NOT NULL",
      params: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_uv_name ON usageViews(name)",
      "CREATE INDEX IF NOT EXISTS idx_uv_created ON usageViews(createdAt DESC)",
    ],
  },
  // Usage Observatory W4-C (migration 010) — request tags, an annotation
  // layer OVER usageHistory (no foreign key — the schema's cross-table
  // style). The ledger's batch tag lookup rides idx_urt_usageId; the
  // PUT-replace API rides uq_urt_usageId_name.
  usageRequestTags: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      usageId: "INTEGER NOT NULL",
      name: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_urt_usageId ON usageRequestTags(usageId)",
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_urt_usageId_name ON usageRequestTags(usageId, name)",
    ],
  },
  requestDetails: {
    columns: {
      id: "TEXT PRIMARY KEY",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      status: "TEXT",
      data: "TEXT NOT NULL",
      // Migration 015 — combo attribution (NULL = direct request). Kept in
      // parity with usageHistory.combo so both ledgers tell the same story.
      combo: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_rd_ts ON requestDetails(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_rd_provider ON requestDetails(provider)",
      "CREATE INDEX IF NOT EXISTS idx_rd_model ON requestDetails(model)",
      "CREATE INDEX IF NOT EXISTS idx_rd_conn ON requestDetails(connectionId)",
    ],
  },
  // Storage Covenant Wave B2 — the backup ledger. Rows record backup/restore/
  // drill events. S2 law: this table joins the export-exclusion registry — its
  // error strings carry paths/driver names/SQL errors, an information channel
  // that must never flow into an artifact or a resync.
  backupLedger: {
    columns: {
      id: "TEXT PRIMARY KEY",
      createdAt: "TEXT NOT NULL",
      kind: "TEXT NOT NULL", // backup | restore | drill | purge | failed
      status: "TEXT NOT NULL", // ok | failed
      artifactId: "TEXT",
      sizeBytes: "INTEGER",
      schemaVersion: "INTEGER",
      sourceMode: "TEXT",
      targetMode: "TEXT",
      error: "TEXT", // metadata-only surface; never leaves the ledger (S2)
      meta: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_bl_created ON backupLedger(createdAt DESC)",
    ],
  },
  // Proxy Covenant — migration 011. fitness table for fleet intelligence.
  // PK = (poolId, provider) per decree C14. unfitUntil TTL enables geo-blocks
  // that self-heal. egressCountry seeded by probes and stamped on country_blocked.
  // joins TABLES for export completeness + mysql twin DDL via bootstrap diff.
  proxyFitness: {
    columns: {
      poolId: "TEXT NOT NULL",
      provider: "TEXT NOT NULL DEFAULT ''",
      successCount: "INTEGER NOT NULL DEFAULT 0",
      failureCount: "INTEGER NOT NULL DEFAULT 0",
      successEwma: "REAL NOT NULL DEFAULT 0.5",
      latencyEwmaMs: "INTEGER NOT NULL DEFAULT 0",
      lastOutcomeAt: "TEXT",
      unfit: "INTEGER NOT NULL DEFAULT 0",
      unfitReason: "TEXT",
      unfitUntil: "TEXT",
      egressIp: "TEXT",
      egressCountry: "TEXT",
      updatedAt: "TEXT NOT NULL",
    },
    primaryKey: "PRIMARY KEY (poolId, provider)",
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pf_pool ON proxyFitness(poolId)",
    ],
  },
  // Migration 030 (Proxy Console Separation W2a) — the append-only outcome
  // ledger proxyFitness could never be. proxyFitness OVERWRITES its current
  // state every flush (lastOutcomeAt/successEwma/latencyEwmaMs), so no health
  // series has ever existed; this table appends one row per outcome from the
  // SAME flush path, so the snapshot and the series cannot disagree about how
  // many outcomes happened. Retention: 30 days (migration 030's header +
  // purgeOldUsage/pruneUsage). verdict is a normalized slug ('ok'|'fail');
  // latencyMs NULL = unmeasured, never 0-faked. Declared here so the mysql
  // twin's bootstrap diff creates it identically.
  proxyPoolHealthHistory: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      poolId: "TEXT NOT NULL",
      providerId: "TEXT NOT NULL DEFAULT ''",
      verdict: "TEXT NOT NULL",
      latencyMs: "INTEGER",
      egressIp: "TEXT",
      egressCountry: "TEXT",
      createdAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pphh_pool_ts ON proxyPoolHealthHistory(poolId, createdAt)",
      "CREATE INDEX IF NOT EXISTS idx_pphh_ts ON proxyPoolHealthHistory(createdAt)",
    ],
  },
  // Migration 030 — the persisted egress IP ledger, the append-only twin of
  // poolGeo's in-memory ring (max 8, TTL 1h, erased by a restart). Written
  // ONLY by the egress probe (the one place a fresh country is learned).
  proxyPoolEgressHistory: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      poolId: "TEXT NOT NULL",
      ip: "TEXT NOT NULL",
      country: "TEXT NOT NULL DEFAULT ''",
      createdAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_ppeh_pool_ts ON proxyPoolEgressHistory(poolId, createdAt)",
      "CREATE INDEX IF NOT EXISTS idx_ppeh_ts ON proxyPoolEgressHistory(createdAt)",
    ],
  },
  // Proxy control-plane rebirth W9 (migration 019) — the breaker's own ledger.
  // One row per breaker key (poolId, provider, model): the state machine's
  // durable memory, so model-granular counts round-trip across restarts. The
  // proxyFitness.unfit columns remain the UI/draw view; this table is the
  // breaker's own memory, written by the breaker's flush, read by hydrate().
  circuitBreakerKeys: {
    columns: {
      poolId: "TEXT NOT NULL",
      provider: "TEXT NOT NULL DEFAULT ''",
      model: "TEXT NOT NULL DEFAULT ''",
      state: "TEXT NOT NULL DEFAULT 'healthy'",
      failureCount: "INTEGER NOT NULL DEFAULT 0",
      lastFailureAt: "TEXT",
      cooldownUntil: "INTEGER",
      retryAfterMs: "INTEGER",
      updatedAt: "TEXT NOT NULL",
    },
    primaryKey: "PRIMARY KEY (poolId, provider, model)",
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_cbk_pool ON circuitBreakerKeys(poolId)",
      "CREATE INDEX IF NOT EXISTS idx_cbk_state ON circuitBreakerKeys(state)",
    ],
  },
  // Security & governance (migration 020, ported from 9router-go) — WHAT to
  // scan and WHAT to do. Declared here so the additive auto-sync, the backup
  // export, and the MariaDB twin's bootstrap diff all see it: a policy table
  // missing from this census would vanish on restore while the audit log
  // survived, which is the one asymmetry a security feature must never have.
  guardrailPolicies: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT NOT NULL",
      enabled: "INTEGER NOT NULL DEFAULT 1",
      scope: "TEXT NOT NULL DEFAULT 'global'",
      target: "TEXT",
      direction: "TEXT NOT NULL DEFAULT 'both'",
      detectors: "TEXT NOT NULL DEFAULT '[]'",
      // Pro's grouped pass (026): a policy may carry system-prompt CONTENT.
      // NULL = no prompt (the additive default, so an upgraded database reads
      // exactly as it did). promptPosition is "prepend" | "append" | NULL.
      prompt: "TEXT",
      promptPosition: "TEXT",
      // Migration 027 — the kind switch. NULL = "system" (026 + before, the
      // additive default); "script" reads `turns` and inserts fake history.
      // turns is a JSON array of {role, content}; NULL = no script.
      kind: "TEXT",
      turns: "TEXT",
      action: "TEXT NOT NULL DEFAULT 'log_only'",
      priority: "INTEGER NOT NULL DEFAULT 100",
      notes: "TEXT",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_gp_scope ON guardrailPolicies(scope, target)",
      "CREATE INDEX IF NOT EXISTS idx_gp_enabled ON guardrailPolicies(enabled, priority)",
    ],
  },
  // Security & governance (migration 020) — WHAT MATCHED. One row per
  // (decision, entity); never the matched value itself. createdAtMs is the
  // range-queried integer, createdAt the human-facing ISO stamp.
  guardrailLogs: {
    columns: {
      id: "TEXT PRIMARY KEY",
      policyId: "TEXT",
      scope: "TEXT",
      direction: "TEXT NOT NULL",
      action: "TEXT NOT NULL",
      detector: "TEXT",
      entity: "TEXT",
      severity: "TEXT",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      matchCount: "INTEGER NOT NULL DEFAULT 0",
      excerpt: "TEXT",
      createdAt: "TEXT NOT NULL",
      createdAtMs: "INTEGER NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_gl_created ON guardrailLogs(createdAtMs)",
      "CREATE INDEX IF NOT EXISTS idx_gl_action ON guardrailLogs(action, createdAtMs)",
      "CREATE INDEX IF NOT EXISTS idx_gl_entity ON guardrailLogs(entity, createdAtMs)",
    ],
  },
  // Auth Hardening W1 (migration 016) — the session ledger. One row per issued
  // dashboard session, keyed by the JWT's own `jti`, so a stateless token
  // finally has something to list and something to revoke. `revokedAt` is the
  // kill switch the verifier consults; expiresAt drives the prune. Declared
  // here so the additive auto-sync and the MariaDB twin's bootstrap diff both
  // see it.
  authSessions: {
    columns: {
      id: "TEXT PRIMARY KEY", // the jti — the token's own identity claim
      createdAt: "TEXT NOT NULL",
      lastSeenAt: "TEXT NOT NULL",
      expiresAt: "TEXT NOT NULL",
      ip: "TEXT",
      userAgent: "TEXT",
      label: "TEXT", // operator-facing device name; never trusted as identity
      revokedAt: "TEXT",
      revokedReason: "TEXT",
      // Audience (migration 031, campaign union — inert until W15). NULL is
      // the operator, the only audience before 031; portal rows stamp 'portal'.
      audience: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_as_expires ON authSessions(expiresAt)",
      "CREATE INDEX IF NOT EXISTS idx_as_revoked ON authSessions(revokedAt)",
    ],
  },
  // Auth Hardening W1 (migration 016) — the durable ladder. loginLimiter.js
  // kept its failure counters and its fixed-window counters in module-scope
  // Maps, so a restart wiped every lockout; its own header called that an
  // "accepted residual". This is that store on disk: one row per caller key,
  // carrying BOTH the escalation ladder (fails/tier/lockUntil) and the
  // independent request window (windowStart/windowCount). Times are epoch-ms
  // INTEGER, nullable where "unset" is the honest value. lastActivityAt drives
  // the TTL prune, so the table cannot grow without bound.
  authFailures: {
    columns: {
      ipKey: "TEXT PRIMARY KEY", // the caller key getClientIp() derives
      fails: "INTEGER NOT NULL DEFAULT 0",
      tier: "INTEGER NOT NULL DEFAULT 0",
      lockUntil: "INTEGER",
      windowStart: "INTEGER",
      windowCount: "INTEGER NOT NULL DEFAULT 0",
      lastActivityAt: "INTEGER NOT NULL DEFAULT 0",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_af_last ON authFailures(lastActivityAt)",
    ],
  },
  // Auth Hardening W1 (migration 016) — the audit trail. Nothing recorded a
  // login outcome, a lockout, or a revocation before this wave. `detail` is a
  // metadata-only surface BY CONTRACT: no password, no token and no hash ever
  // reaches it. The column is `eventType`, not `event`, because `event` is a
  // MySQL reserved word and the twin builds its DDL from this very definition.
  authAuditLog: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      ts: "TEXT NOT NULL",
      eventType: "TEXT NOT NULL",
      ip: "TEXT",
      userAgent: "TEXT",
      detail: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_aal_ts ON authAuditLog(ts DESC)",
      "CREATE INDEX IF NOT EXISTS idx_aal_event ON authAuditLog(eventType, ts DESC)",
    ],
  },
  // The credential store (migration 017) — one row per dashboard operator.
  //
  // WHY A TABLE AND NOT settings.password: the settings blob is a single JSON
  // document with no unique constraint and no per-field identity, so a username
  // has nowhere to live and nothing stops a second operator colliding with the
  // first. More to the point, the v0.9.87 hardening made settings a
  // trust-on-write surface; a credential belongs in a row with its own column,
  // its own UNIQUE index, and its own created/updated/lastLogin stamps.
  //
  // ONE USER BY DESIGN. The Star's decree is a single operator — no roles, no
  // permission tiers, no second seat. `username` is UNIQUE so the table CANNOT
  // silently grow a second row through a racing insert, but there is no role
  // column and no admin flag: the door has one occupant, and the schema says so.
  //
  // `username` is UNIQUE via a NAMED INDEX rather than inline UNIQUE, matching
  // apiKeys.keyHash: the additive auto-sync strips inline UNIQUE, so the index
  // is the self-healing declaration and the versioned chain + the twin's
  // bootstrap diff both read it from here.
  authUsers: {
    columns: {
      id: "TEXT PRIMARY KEY",
      username: "TEXT NOT NULL",
      passwordHash: "TEXT NOT NULL",
      disabledAt: "TEXT",
      lastLoginAt: "TEXT",
      // The second lock (migration 029). All three nullable: a row written
      // before enrollment reads as "no 2FA", which is the behavior an
      // un-enrolled install already has — no backfill, no version branch.
      totpSecret: "TEXT",   // base32; NULL = no enrollment
      totpEnabled: "INTEGER", // 0/1; NULL = not enrolled
      backupCodes: "TEXT",  // JSON array of sha256 digests; NULL = none
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_users_username ON authUsers(username)",
    ],
  },
  // Tenant identity (migration 031, campaign union — inert until W15). BESIDE
  // authUsers, never inside it: 017's one-user decree governs the operator's
  // credential seat, and the Star's 2026-11-28 word supersedes only its scope
  // (see .omp/plans/CAMPAIGN.md). id is `usr_` + 24 hex; tokenHash is sha256
  // hex; tokenPrefix is the 8-char display slice; enabled=0 revokes the row
  // without deleting it. No repo binds this table this wave (the usersRepo.js
  // name belongs to authUsers); W15 lands the tenant repo under a distinct name.
  users: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT",
      tokenHash: "TEXT",
      tokenPrefix: "TEXT",
      enabled: "INTEGER DEFAULT 1",
      createdAt: "TEXT",
    },
  },
  // Trust inbox (migration 030) — the other half of the security log's story.
  //
  // The security log is a LEDGER: it records everything, forever (30 days),
  // and it is read deliberately. This table is an INBOX: the handful of things
  // that happen TO the operator — a key revoked, a guardrail blocking traffic —
  // which deserve a glance and then a dismissal. `read` is the 0/1 dismissal
  // flag (INTEGER, never a TEXT boolean: the twin's DDL reads this very
  // definition). `detail` is metadata JSON only — no credential, no key, no
  // matched text ever rides it, same contract as authAuditLog.detail.
  //
  // Either ORDERING column is epoch-ms INTEGER, not ISO TEXT: an inbox is
  // always read newest-first and range-pruned on `createdAt`, and an integer
  // comparison is what SQLite can serve from an index without parsing first.
  trustEvents: {
    columns: {
      id: "TEXT PRIMARY KEY",
      kind: "TEXT NOT NULL",
      title: "TEXT NOT NULL",
      detail: "TEXT", // JSON, metadata only
      read: "INTEGER NOT NULL DEFAULT 0", // 0 = unread, 1 = read
      createdAt: "INTEGER NOT NULL", // epoch ms
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_te_created ON trustEvents(createdAt DESC)",
      "CREATE INDEX IF NOT EXISTS idx_te_read ON trustEvents(read, createdAt DESC)",
    ],
  },
  // Security log (migration 030) — the append-only per-key audit trail.
  //
  // One row per security-relevant act: a key minted, a key revoked, a rate or
  // budget denial at the gate, a guardrail block. `keyId` is nullable because
  // not every act has an identity (a keyless passthrough denial, a global
  // budget); the READ surface masks it to keyPrefix form and never returns a
  // full key — the column stores an id, never a secret.
  //
  // Append-only BY CONTRACT: no repo function ever UPDATEs a row here. The
  // only delete is the 30-day retention prune, enforced ON WRITE — every
  // append prunes what has aged out first, so the table cannot grow past its
  // window even on an install with no scheduler.
  securityLog: {
    columns: {
      id: "TEXT PRIMARY KEY",
      keyId: "TEXT",
      kind: "TEXT NOT NULL",
      detail: "TEXT", // JSON, metadata only
      ip: "TEXT",
      createdAt: "INTEGER NOT NULL", // epoch ms — the range-queried integer
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_sl_created ON securityLog(createdAt)",
      "CREATE INDEX IF NOT EXISTS idx_sl_kind ON securityLog(kind, createdAt)",
      "CREATE INDEX IF NOT EXISTS idx_sl_key ON securityLog(keyId, createdAt)",
    ],
  },
  // The log pipeline (migration 018) — three streams in one ledger.
  //
  // The harbor had two rooms and no door between them: the gateway's console
  // room, its container room, and its request ledger each kept their own
  // records and none of them could be joined to another. This table is that
  // door. `stream` names which of the three a row came from, so one table
  // answers "what happened" without pretending the three are the same thing.
  //
  // `ts` is epoch-ms INTEGER, not the TEXT ISO this schema uses elsewhere:
  // this ledger is ordered and range-queried on every read, and an integer
  // comparison is the comparison SQLite can serve from an index without
  // parsing a string first. `authFailures` (016) already set the precedent.
  //
  // `lvl` is the numeric severity — 10 debug, 20 info, 30 warn, 40 error,
  // 50 fatal — so a threshold filter is `lvl >= ?` rather than a chain of
  // string equality tests. The numeric names are open; nothing here asserts
  // a vocabulary.
  //
  // `id` is INTEGER PRIMARY KEY AUTOINCREMENT and is the CURSOR ANCHOR:
  // rowid order IS arrival order, monotonically, with no tie-break to invent —
  // which epoch-ms timestamps cannot promise (two lines can share a
  // millisecond). Paginating "everything after what I last saw" is therefore
  // `WHERE id > ?`, and a client that reconnects mid-stream resumes without
  // a duplicate and without a gap.
  //
  // TRUNCATION FLAGS ARE COLUMNS, NOT JSON. `truncMsg`/`truncMeta` are
  // dedicated flags precisely so a truncation is never something a reader has
  // to notice inside a clamped blob — if the flag lived in `meta`, a consumer
  // that did not know to look would silently read a clipped line as the
  // whole truth. The clamps themselves (8,000 chars on `msg`, 16,000 on
  // `meta`) are enforced at the write door, not here.
  //
  // `reqId`/`upstreamId`/`provider` mirror usageHistory's join keys: a request
  // that reached an upstream carries one id on both ledgers, so a log line
  // and the usage it produced can be read together.
  logEvents: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT", // arrival order + cursor anchor
      ts: "INTEGER NOT NULL", // epoch ms
      lvl: "INTEGER NOT NULL", // 10 debug · 20 info · 30 warn · 40 error · 50 fatal
      stream: "TEXT NOT NULL", // 'console' | 'container' | 'request'
      reqId: "TEXT", // the gateway request id
      upstreamId: "TEXT", // the provider's own id for THIS upstream call
      provider: "TEXT",
      tag: "TEXT", // existing topic tag — COMBO / FETCH / RETRY / AUTH …
      msg: "TEXT NOT NULL", // clamped to 8,000 chars at the write door
      meta: "TEXT", // JSON, clamped to 16,000
      truncMsg: "INTEGER DEFAULT 0", // dedicated flags — never inside meta
      truncMeta: "INTEGER DEFAULT 0",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS ix_log_ts ON logEvents(ts)",
      "CREATE INDEX IF NOT EXISTS ix_log_req ON logEvents(reqId)",
      "CREATE INDEX IF NOT EXISTS ix_log_up ON logEvents(upstreamId)",
      "CREATE INDEX IF NOT EXISTS ix_log_provider ON logEvents(provider)",
    ],
  },
  // Request attempt ledger (migration 031, campaign union — inert until W2).
  // One coalesced row per attempt: PENDING then terminal, joined by requestId,
  // read newest-first through createdAt. httpStatus/latencyMs/tokensJson/
  // errorCode are nullable because the PENDING row does not know them yet.
  requestAttempts: {
    columns: {
      id: "TEXT PRIMARY KEY",
      requestId: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      status: "TEXT NOT NULL",
      httpStatus: "INTEGER",
      latencyMs: "INTEGER",
      tokensJson: "TEXT",
      errorCode: "TEXT",
      createdAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS ix_req_attempts_request ON requestAttempts(requestId)",
      "CREATE INDEX IF NOT EXISTS ix_req_attempts_created ON requestAttempts(createdAt)",
    ],
  },
};

export function buildCreateTableSql(name, def) {
  const cols = Object.entries(def.columns).map(([k, v]) => `${k} ${v}`);
  if (def.primaryKey) cols.push(def.primaryKey);
  return `CREATE TABLE IF NOT EXISTS ${name} (${cols.join(", ")})`;
}
