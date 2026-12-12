// The Usage page's provider list (src/shared/utils/usageProviders.js).
//
// Two sources, deduped by provider id: active LLM connections and keyless
// noAuth free lanes. Hidden providers are excluded from BOTH — they are
// filtered off the Providers page, so appearing in Usage (zero traffic, on a
// leftover connection or as a keyless lane) is a leak. The connection half was
// the missing guard: mibp's isHiddenProvider covers it upstream, Vela's inline
// filter checked only the noAuth branch.
//
// This test drives the real AI_PROVIDERS map (devin-cli is hidden on disk), so
// it proves the guard against the registry rather than a fixture that agrees
// with whatever the filter happens to do.
import { describe, it, expect } from "vitest";
import { buildUsageProviderList, isLLMUsageProvider } from "../../src/shared/utils/usageProviders.js";

const isLLM = () => true;

describe("isLLMUsageProvider", () => {
  it("keeps providers with no serviceKinds and ones carrying llm", () => {
    expect(isLLMUsageProvider("openai")).toBe(true);
    expect(isLLMUsageProvider("assemblyai")).toBe(false); // stt-only
  });
});

describe("buildUsageProviderList", () => {
  it("drops a hidden provider's leftover connection", () => {
    const list = buildUsageProviderList({
      connections: [
        { provider: "openai", isActive: true },
        { provider: "bluesminds", isActive: true }, // hidden in the registry
      ],
      isLLMProvider: isLLM,
    });
    expect(list.map((p) => p.provider)).toEqual(["openai"]);
  });

  it("keeps a visible provider and dedupes repeats", () => {
    const list = buildUsageProviderList({
      connections: [
        { provider: "openai", isActive: true },
        { provider: "openai", isActive: true },
      ],
      isLLMProvider: isLLM,
    });
    expect(list).toHaveLength(1);
    expect(list[0].provider).toBe("openai");
  });

  it("drops inactive connections and non-LLM lanes", () => {
    const list = buildUsageProviderList({
      connections: [
        { provider: "openai", isActive: false },
        { provider: "anthropic", isActive: true },
      ],
      isLLMProvider: (id) => id !== "anthropic",
    });
    expect(list).toEqual([]);
  });

  it("adds keyless noAuth free lanes, but never a hidden one", () => {
    const list = buildUsageProviderList({
      freeProviders: {
        opencode: { id: "opencode", name: "OpenCode", noAuth: true },
        ghost: { id: "ghost", name: "Ghost", noAuth: true, hidden: true },
      },
      freeTierProviders: {
        zen: { id: "zen", name: "Zen", noAuth: true },
        "hidden-tier": { id: "hidden-tier", name: "Hidden Tier", noAuth: true, hidden: true },
      },
      isLLMProvider: isLLM,
    });
    expect(list.map((p) => p.provider).sort()).toEqual(["opencode", "zen"]);
  });

  it("never re-adds a noAuth lane already present as a connection", () => {
    const list = buildUsageProviderList({
      connections: [{ provider: "opencode", isActive: true }],
      freeProviders: { opencode: { id: "opencode", name: "OpenCode", noAuth: true } },
      isLLMProvider: isLLM,
    });
    expect(list).toHaveLength(1);
    expect(list[0].name).toBeUndefined(); // the connection entry, not the free-lane entry
  });

  it("carries the node name for a custom compatible provider", () => {
    const list = buildUsageProviderList({
      connections: [{ provider: "custom-node", isActive: true }],
      nodeNameMap: { "custom-node": "My Node" },
      isLLMProvider: isLLM,
    });
    expect(list[0].nodeName).toBe("My Node");
  });
});
