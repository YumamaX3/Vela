// Quota header helpers for the gateway success path.
// Inbound capture from a provider registry row is not wired here: the
// default executor response path is outside this wave's edit scope.

function finiteCount(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null;
}

export function parseQuotaHeaders(headers) {
  const get = (name) => {
    try { const v = headers?.get?.(name); return v == null || v === "" ? null : v; } catch { return null; }
  };
  const out = {};
  const names = [
    "x-quota-remaining-requests",
    "x-quota-remaining-tokens",
    "x-ratelimit-remaining-requests",
    "x-ratelimit-remaining-tokens",
    "retry-after",
  ];
  for (const name of names) {
    const v = finiteCount(get(name));
    if (v !== null) out[name] = v;
  }
  return out;
}

export function buildQuotaHeaders({ tokensUsed = 0, costCentsUsed = 0, tokenBudgetDaily = null, spendCapDailyCents = null } = {}) {
  const headers = {};
  const used = finiteCount(tokensUsed);
  const spend = finiteCount(costCentsUsed);
  const tokenLimit = finiteCount(tokenBudgetDaily);
  const spendLimit = finiteCount(spendCapDailyCents);
  if (tokenLimit !== null && tokenLimit > 0 && used !== null) {
    headers["x-vela-quota-limit-tokens"] = String(tokenLimit);
    headers["x-vela-quota-remaining-tokens"] = String(Math.max(0, tokenLimit - used - 1));
  }
  if (spendLimit !== null && spendLimit > 0 && spend !== null) {
    headers["x-vela-quota-limit-spend-cents"] = String(spendLimit);
    headers["x-vela-quota-remaining-spend-cents"] = String(Math.max(0, spendLimit - spend));
  }
  return headers;
}

export function quotaHeadersForKey(key, usage) {
  if (!key) return {};
  const hasAxis = (key.tokenBudgetDaily != null && Number(key.tokenBudgetDaily) > 0)
    || (key.spendCapDailyCents != null && Number(key.spendCapDailyCents) > 0);
  if (!hasAxis) return {};
  return buildQuotaHeaders({
    tokensUsed: usage?.tokens ?? 0,
    costCentsUsed: usage?.costCents ?? 0,
    tokenBudgetDaily: key.tokenBudgetDaily,
    spendCapDailyCents: key.spendCapDailyCents,
  });
}
