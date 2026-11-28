// Storage Covenant Wave C1 — the replay-class registry (BINDING LAW).
//
// plans/storage-covenant.md Phase 10 taxonomy: every barrel writer maps to
// exactly one replay class. The mirror pump (Wave C3) applies outbox rows
// through these shapes; the decorator (Wave C2) captures per class:
//
//   idempotent-upsert  {fnName, args} — replay any number of times, same
//     terminal state (kv upserts, deletes-by-id, toggles, full-scope replaces).
//   identity-carrying  {fnName, args, identity} — the GENERATED uuid/hash/
//     timestamp captured from the sqlite execution; replay inserts the SAME
//     identity. Without capture, createCombo re-mints a uuid on the twin and
//     combos.name UNIQUE turns every retry into a poison loop.
//   rmw-stale-hazard   read-modify-write — applied cursor-monotonically; the
//     seq-dedupe row rides the SAME mysql transaction (at-least-once delivery
//     deduped at apply).
//   exempt             never mirrored via arg-replay: usage rows flow through
//     the divergence sweep + watermark resync (saveRequestUsage), buffered
//     flush writes are uncaptureable at facade return (saveRequestDetail),
//     appendRequestLog buffers into requestAttempts (W2 ledger) and is
//     flush-owned, so nothing exists to replay at facade return.
//
// The registry is pure data + a lookup — no adapter access — so it sits in
// src/lib/db/mirror/ (the orchestration layer) without tripping the census
// ratchet. ensureInternalKey's identity is DETERMINISTIC only when
// API_KEY_SECRET matches across stores (the stated precondition).
export const REPLAY_CLASS = {
  IDEMPOTENT_UPSERT: "idempotent-upsert",
  IDENTITY_CARRYING: "identity-carrying",
  RMW_STALE_HAZARD: "rmw-stale-hazard",
  EXEMPT: "exempt",
};

export const REPLAY_CLASSES = {
  // ─── idempotent-upsert ─────────────────────────────────────────────────
  deleteProviderConnection: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteProviderConnectionsByProvider: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  reorderProviderConnections: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteProviderNode: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteProxyPool: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteCombo: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteApiKey: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  touchKeyLastUsed: REPLAY_CLASS.IDEMPOTENT_UPSERT, // 60s throttle lives INSIDE the repo (plan: outbox sizing depends on it)
  setModelAlias: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteModelAlias: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  addCustomModel: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteCustomModel: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  setMitmAliasAll: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  // updatePricing merges model keys into the provider's kv row — the merge is
  // monotonic per key and the kv write is ON CONFLICT DO UPDATE with the fully
  // merged value, so replay converges (never removes; deletes ride reset/clear).
  updatePricing: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  resetPricing: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  resetAllPricing: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  replaceSyncedPricing: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  clearSyncedPricing: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  disableModels: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  enableModels: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  // Security & governance (migration 020). The policy store always passes the
  // FULL merged row, so REPLACE/INSERT OR REPLACE converges on replay. Audit
  // rows carry the id the store minted, so a replay rewrites the same line;
  // the clear is a predicate delete whose terminal state is the same whether
  // it runs once or five times. No matched value ever rides these args.
  upsertGuardrailPolicy: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteGuardrailPolicy: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  insertGuardrailLog: REPLAY_CLASS.IDEMPOTENT_UPSERT,
  deleteGuardrailLogs: REPLAY_CLASS.IDEMPOTENT_UPSERT,

  // ─── identity-carrying ─────────────────────────────────────────────────
  createCombo: REPLAY_CLASS.IDENTITY_CARRYING, // mints uuid + createdAt/updatedAt
  createApiKey: REPLAY_CLASS.IDENTITY_CARRYING, // mints key/hash/prefix/id/createdAt
  createProviderConnection: REPLAY_CLASS.IDENTITY_CARRYING, // access_token/oauth path mints id + timestamps
  createProviderNode: REPLAY_CLASS.IDENTITY_CARRYING,
  createProxyPool: REPLAY_CLASS.IDENTITY_CARRYING,
  ensureInternalKey: REPLAY_CLASS.IDENTITY_CARRYING, // deterministic iff API_KEY_SECRET matches across stores

  // ─── rmw-stale-hazard ──────────────────────────────────────────────────
  updateSettings: REPLAY_CLASS.RMW_STALE_HAZARD,
  updateProviderConnection: REPLAY_CLASS.RMW_STALE_HAZARD,
  updateApiKey: REPLAY_CLASS.RMW_STALE_HAZARD,
  updateCombo: REPLAY_CLASS.RMW_STALE_HAZARD,
  updateProviderNode: REPLAY_CLASS.RMW_STALE_HAZARD,
  updateProxyPool: REPLAY_CLASS.RMW_STALE_HAZARD,
  cleanupProviderConnections: REPLAY_CLASS.RMW_STALE_HAZARD,

  // ─── exempt ────────────────────────────────────────────────────────────
  // Proxy Covenant: fitness writes through batched upsert — divergence sweep + watermark resync
  upsertFitnessBatch: REPLAY_CLASS.EXEMPT,
  upsertFitnessUnfit: REPLAY_CLASS.EXEMPT, // W1 narrow writer — same sweep/resync law
  resetFitness: REPLAY_CLASS.EXEMPT, // deletion follows same pattern as deleteProxyPool
  clearAllFitnessRows: REPLAY_CLASS.EXEMPT, // bulk deletion, same owner
  // W9 — the breaker's own ledger (circuitBreakerKeys): single-writer
  // (circuitBreaker.flushNow), restarted from its own hydrate(), so outbox
  // capture would double-apply what hydrate already restores. Exempt.
  upsertBreakerBatch: REPLAY_CLASS.EXEMPT,
  deleteBreakerRow: REPLAY_CLASS.EXEMPT,
  deleteBreakerRowsByPool: REPLAY_CLASS.EXEMPT,
  clearBreakerRows: REPLAY_CLASS.EXEMPT,

  saveRequestUsage: REPLAY_CLASS.EXEMPT, // divergence sweep + usage watermark resync
  saveRequestDetail: REPLAY_CLASS.EXEMPT, // writeBuffer → flush mints ids at flush time — uncaptureable (Phase 10)
  appendRequestLog: REPLAY_CLASS.EXEMPT, // W2 buffered attempt ledger — flush-owned
};

/** Classify a barrel writer by name. Returns null for reads/unknown names. */
export function classifyWriter(fnName) {
  return REPLAY_CLASSES[fnName] ?? null;
}
