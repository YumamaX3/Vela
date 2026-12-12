import { FREE_PROVIDERS, FREE_TIER_PROVIDERS, AI_PROVIDERS } from "@/shared/constants/providers";

// Keep providers without serviceKinds (default LLM) or with "llm" in serviceKinds.
export function isLLMUsageProvider(id) {
  const p = AI_PROVIDERS[id];
  if (!p?.serviceKinds) return true;
  return p.serviceKinds.includes("llm");
}

// The Usage page's provider list, from two sources deduped by provider id:
//   1. Active LLM connections (one entry per provider).
//   2. noAuth free providers that need no connection (e.g. opencode).
//
// Hidden providers are excluded from BOTH. The Providers page filters `hidden`,
// so a hidden provider surfacing in Usage — with zero traffic, on a leftover
// connection or as a keyless lane — is a leak. Upstream (mibp) keeps exactly
// this guard in a pure util; keeping it here rather than inline in the component
// is what lets a test prove it.
export function buildUsageProviderList({
  connections = [],
  freeProviders = {},
  freeTierProviders = {},
  nodeNameMap = {},
  isLLMProvider = isLLMUsageProvider,
} = {}) {
  const seen = new Set();
  const unique = connections
    .filter((c) => {
      if (c.isActive === false) return false;
      if (!isLLMProvider(c.provider)) return false;
      if (AI_PROVIDERS[c.provider]?.hidden) return false;
      if (seen.has(c.provider)) return false;
      seen.add(c.provider);
      return true;
    })
    .map((c) => ({
      ...c,
      nodeName: nodeNameMap[c.provider] || null,
    }));

  // Spanning both the category:"free" map and the hybrid freeTier noAuth lane
  // (OpenCode Zen: keyless until a key is added).
  const noAuthProviders = [...Object.values(freeProviders), ...Object.values(freeTierProviders)]
    .filter((p) => p.noAuth && !p.hidden && !seen.has(p.id) && isLLMProvider(p.id))
    .map((p) => ({ provider: p.id, name: p.name }));

  return [...unique, ...noAuthProviders];
}

export { FREE_PROVIDERS, FREE_TIER_PROVIDERS, AI_PROVIDERS };
