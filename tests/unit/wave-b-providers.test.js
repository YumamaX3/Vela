// Wave B registry ports: transport gate outcomes pinned as behavior, not file presence.
// Each block drives the real generated registry index and the real PROVIDERS build.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import { TTS_MODELS_CONFIG } from "../../open-sse/config/ttsModels.js";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";
import { getUsageForProvider } from "../../open-sse/services/usage.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const entry = (id) => REGISTRY.find((e) => e.id === id);
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

describe("wave B1 registry rows land dialable where they carry a transport", () => {
  it("meta carries three transports and an openai modelsFetcher", () => {
    const e = entry("meta");
    expect(e, "meta entry").toBeTruthy();
    expect(PROVIDERS.meta?.baseUrl).toBe("https://api.meta.ai/v1/chat/completions");
    expect(PROVIDERS.meta?.transports?.map((t) => t.format)).toEqual(["openai", "claude", "openai-responses"]);
    expect(e.modelsFetcher).toEqual({ url: "https://api.meta.ai/v1/models", type: "openai" });
    expect(e.models.map((m) => m.id)).toContain("muse-spark");
  });

  it("hive seeds short ids that rewrite to provider-prefixed upstream ids", () => {
    const e = entry("hive");
    expect(PROVIDERS.hive?.baseUrl).toBe("https://api.thehive.ai/api/v3/chat/completions");
    const short = e.models.find((m) => m.id === "deepseek-v4.1-flash");
    expect(short?.upstreamModelId).toBe("deepseek-ai/deepseek-v4.1-flash");
  });

  it("desearch is a search shelf row with no chat transport", () => {
    const e = entry("desearch");
    expect(e.serviceKinds).toEqual(["webSearch"]);
    expect(PROVIDERS.desearch).toBeUndefined();
    expect(PROVIDER_MEDIA.desearch?.searchConfig?.baseUrl).toBe("https://api.desearch.ai/web");
  });

  it("opendesign-go, deeprelay, qwencloud and synthetic are dialable with declared wallets", () => {
    expect(PROVIDERS["opendesign-go"]?.baseUrl).toContain("amr-link.open-design.ai");
    expect(PROVIDERS.deeprelay?.baseUrl).toBe("https://api.deeprelay.ai/v1/chat/completions");
    expect(PROVIDERS.deeprelay?.transports?.map((t) => t.format)).toEqual(["openai", "claude", "openai-responses"]);
    expect(PROVIDERS.qwencloud?.baseUrl).toContain("token-plan.maas.qwencloudapi.com");
    expect(PROVIDERS.synthetic?.usage?.url).toBe("https://api.synthetic.new/v2/quotas");
  });

  it("sensenova-intl clones the cn shape on the intl host", () => {
    const e = entry("sensenova-intl");
    expect(PROVIDERS["sensenova-intl"]?.baseUrl).toBe("https://token.sensenova.ai/v1/chat/completions");
    expect(e.models.map((m) => m.id)).toContain("sensenova-6.8-flash");
    expect(e.serviceKinds).toEqual(["llm", "image", "imageToText"]);
  });
});

describe("wave B2 transport gate: plain chat rows dial, search rows stay shelved", () => {
  it("plain chat ids resolve a transport", () => {
    for (const [id, url] of [
      ["sumopod", "https://ai.sumopod.com/v1/chat/completions"],
      ["helbi", "https://api.helbi.id/v1/chat/completions"],
      ["daoxe", "https://api.daoxe.com/v1/chat/completions"],
      ["openadapter", "https://api.openadapter.in/v1/chat/completions"],
      ["kenari", "https://kenari.id/v1/chat/completions"],
      ["atmorouter", "https://atmorouter.dev/v1/chat/completions"],
      ["megaseek", "https://api.megaseek.dev/v1/chat/completions"],
      ["hcnsec", "https://api.hcnsec.cn/v1/chat/completions"],
    ]) {
      expect(PROVIDERS[id]?.baseUrl, id).toBe(url);
    }
  });

  it("kenari publishes under the ki alias and atmorouter under atmo", () => {
    expect(entry("kenari")?.alias).toBe("ki");
    expect(entry("atmorouter")?.alias).toBe("atmo");
    expect(PROVIDER_MODELS.ki?.length).toBeGreaterThan(0);
    expect(PROVIDER_MODELS.atmo?.length).toBeGreaterThan(0);
  });

  it("specstream is search-only on the media shelf with a GET contract", () => {
    const e = entry("specstream");
    expect(e.serviceKinds).toEqual(["webSearch"]);
    expect(PROVIDERS.specstream).toBeUndefined();
    expect(PROVIDER_MEDIA.specstream?.searchConfig?.method).toBe("GET");
    expect(PROVIDER_MEDIA.specstream?.searchConfig?.baseUrl).toBe("https://api.specstream.ai/v1/web-search");
  });

  it("keenable is search plus fetch, never chat", () => {
    const e = entry("keenable");
    expect(e.serviceKinds).toEqual(["webSearch", "webFetch"]);
    expect(PROVIDERS.keenable).toBeUndefined();
    expect(PROVIDER_MEDIA.keenable?.fetchConfig?.baseUrl).toBe("https://api.keenable.ai/v1/fetch");
  });

  it("hcnsec chat row excludes the embedding and speech ids", () => {
    const ids = entry("hcnsec").models.map((m) => m.id);
    expect(ids).toContain("DeepSeek-V4-Flash");
    expect(ids.some((i) => /embedding/i.test(i))).toBe(false);
    expect(ids.some((i) => /stepaudio/i.test(i))).toBe(false);
    expect(entry("hcnsec").serviceKinds).toEqual(["llm"]);
  });

  it("megaseek is a plain chat row with passthrough and no static catalogue", () => {
    const e = entry("megaseek");
    expect(e.passthroughModels).toBe(true);
    expect(e.models).toEqual([]);
    expect(e.transport.usage).toBeUndefined();
  });

  it("commandcode-goat marks the twelve claude-only ids for the messages lane", () => {
    const e = entry("commandcode-goat");
    const claudeOnly = e.models.filter((m) => m.supportedFormats?.includes("claude"));
    expect(claudeOnly.length).toBe(12);
    expect(claudeOnly.every((m) => m.targetFormat === "claude")).toBe(true);
    expect(PROVIDERS["commandcode-goat"]?.transports?.map((t) => t.format)).toEqual(["openai", "claude", "openai-responses"]);
  });

  it("refused protocols stay absent from the registry", () => {
    for (const id of ["autoclaw", "qoder-team", "kimi-coding"]) {
      expect(entry(id), id).toBeUndefined();
      expect(PROVIDERS[id], id).toBeUndefined();
    }
    // kimi-coding survives only as an alias of the existing kimi provider.
    expect(entry("kimi")?.aliases).toContain("kimi-coding");
  });
});

describe("wave B1 usage lanes answer through the dispatcher", () => {
  it("synthetic without a key explains itself instead of throwing", async () => {
    const out = await getUsageForProvider({ provider: "synthetic", apiKey: null });
    expect(out.message).toMatch(/Synthetic API key/);
  });

  it("deeprelay without a key explains itself instead of throwing", async () => {
    const out = await getUsageForProvider({ provider: "deeprelay", apiKey: "" });
    expect(out.message).toMatch(/DeepRelay API key/);
  });

  it("opendesign-go without a control key names the missing credential", async () => {
    const out = await getUsageForProvider({ provider: "opendesign-go", apiKey: "sk-amr-x", providerSpecificData: {} });
    expect(out.message).toMatch(/control key/i);
  });
});

describe("wave B3 catalog deltas are present once, on the right rows", () => {
  it("jev-1.14 sits on opencode-go as a systemone model with its lane config", () => {
    const e = entry("opencode-go");
    const jev = e.models.find((m) => m.id === "jev-1.14");
    expect(jev?.kind).toBe("systemone");
    expect(e.systemoneConfig?.baseUrl).toContain("/systemone");
    expect(e.serviceKinds).toContain("systemone");
  });

  it("cloudflare gains the seven replacements and the four systemone rows", () => {
    const ids = entry("cloudflare-ai").models.map((m) => m.id);
    for (const id of [
      "@cf/deepseek-ai/deepseek-v4.1-flash-1017",
      "@cf/google/gemma-4-26b-a4b-it",
      "@cf/qwen/qwen3.8-27b",
      "@cf/zai-org/glm-5.3",
      "@cf/openai/gpt-oss-120b",
      "@cf/openai/gpt-oss-20b",
      "@cf/meta/llama-4-scout-17b-16e-instruct",
    ]) expect(ids, id).toContain(id);
    const omni = entry("cloudflare-ai").models.find((m) => m.id === "@cf/cloudflare/clef-omni");
    expect(omni).toMatchObject({ kind: "systemone", upstreamModelId: "clef-omni" });
    const clairic = entry("cloudflare-ai").models.find((m) => m.id === "@cf/cloudflare/clairic");
    expect(clairic).toMatchObject({ kind: "systemone", payloadShape: "fields" });
    expect(entry("cloudflare-ai").serviceKinds).toContain("systemone");
  });

  it("elevenlabs carries the v4 family, the scribe rows and the stt lane", () => {
    const e = entry("elevenlabs");
    expect(e.serviceKinds).toEqual(["tts", "stt"]);
    expect(e.models.map((m) => m.id)).toContain("scribe_v3");
    expect(e.sttConfig?.baseUrl).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    const ttsIds = TTS_MODELS_CONFIG.elevenlabs.models.map((m) => m.id);
    expect(ttsIds).toContain("eleven_v4");
    expect(ttsIds).toContain("eleven_v4_turbo");
    expect(ttsIds).toContain("eleven_v3");
  });

  it("openrouter speech gains the eleven v4 turbo and fish drama rows", () => {
    const ids = TTS_MODELS_CONFIG.openrouter.models.map((m) => m.id);
    expect(ids).toContain("elevenlabs/eleven-v4-turbo");
    expect(ids).toContain("fish-audio/drama-3");
  });

  it("edge-tts defaults include the Indonesian voices", () => {
    const ids = TTS_MODELS_CONFIG["edge-tts"].defaults.map((v) => v.id);
    expect(ids).toContain("id-ID-ArdiNeural");
    expect(ids).toContain("id-ID-GadisNeural");
  });
});

describe("wave B3/B4 source-level stamps", () => {
  it("kiro catalog fetch stamps TokenType by auth method", () => {
    const src = read("open-sse/services/kiroModels.js");
    expect(src).toContain('"TokenType": "API_KEY"');
    expect(src).toContain('"TokenType": "EXTERNAL_IDP"');
    expect(src).toContain("authMethod === \"api_key\"");
  });

  it("kenari free ids carry their Go caps rows", () => {
    const caps = getCapabilitiesForModel("kenari", "llama-3-3-70b-instruct:free");
    expect(caps.tools).toBe(true);
    expect(caps.contextWindow).toBe(131072);
    const vl = getCapabilitiesForModel("kenari", "nvidia/nemotron-3.5-super-vl:free");
    expect(vl.vision).toBe(true);
    expect(vl.contextWindow).toBe(1000000);
  });
});
