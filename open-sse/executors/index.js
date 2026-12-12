import { AntigravityExecutor } from "./antigravity.js";
import { BedrockExecutor } from "./bedrock.js";
import { MinimaxCodeExecutor } from "./minimax-code.js";
import { OpenCodeZenExecutor } from "./opencode-zen.js";
import { XiaomiMimoExecutor } from "./xiaomi-mimo.js";
import { ChatGptWebExecutor } from "./chatgpt-web.js";
import { DeepSeekWebExecutor } from "./deepseek-web.js";
import { GeminiWebExecutor } from "./gemini-web.js";
import { MuseWebExecutor } from "./muse-web.js";
import { UcWebExecutor } from "./uc-web.js";
import { VeoAiFreeWebExecutor } from "./veoaifree-web.js";
import { AzureExecutor } from "./azure.js";
import { GeminiCLIExecutor } from "./gemini-cli.js";
import { GithubExecutor } from "./github.js";
import { IFlowExecutor } from "./iflow.js";
import { QoderExecutor } from "./qoder.js";
import { KiroExecutor } from "./kiro.js";
import { KimchiExecutor } from "./kimchi.js";
import { CodexExecutor } from "./codex.js";
import { CursorExecutor } from "./cursor.js";
import { VertexExecutor } from "./vertex.js";
import { OpenCodeExecutor } from "./opencode.js";
import { OpenCodeGoExecutor } from "./opencode-go.js";
import { GrokWebExecutor } from "./grok-web.js";
import { GrokCliExecutor } from "./grok-cli.js";
import { PerplexityWebExecutor } from "./perplexity-web.js";
import { OllamaLocalExecutor } from "./ollama-local.js";
import { CommandCodeExecutor } from "./commandcode.js";
import { XiaomiTokenplanExecutor } from "./xiaomi-tokenplan.js";
import { MimoFreeExecutor } from "./mimo-free.js";
import { FreebuffExecutor } from "./freebuff.js";
import { CodeBuddyFamilyExecutor } from "./codebuddy-family.js";
import { CODEBUDDY_PROFILES } from "../shared/codebuddy/profiles.js";
import TraeExecutor from "./trae.js";
import ZedExecutor from "./zed.js";
import WindsurfExecutor from "./windsurf.js";
import { DefaultExecutor } from "./default.js";
import { ClaudeExecutor } from "./claude.js";
import { MistralExecutor } from "./mistral.js";
import { GoogleAiPlanExecutor } from "./google-ai-plan.js";
import { DevinCliExecutor } from "./devin-cli.js";
import { ZcodePlanExecutor } from "./zcode-plan.js";
import { FreePiExecutor } from "./freepi.js";

const executors = {
  antigravity: new AntigravityExecutor(),
  bedrock: new BedrockExecutor(),
  "minimax-code": new MinimaxCodeExecutor(),
  "minimax-code-global": new MinimaxCodeExecutor(),
  "opencode-zen": new OpenCodeZenExecutor(),
  ocz: new OpenCodeZenExecutor(),
  "xiaomi-mimo": new XiaomiMimoExecutor(),
  "chatgpt-web": new ChatGptWebExecutor(),
  "deepseek-web": new DeepSeekWebExecutor(),
  "gemini-web": new GeminiWebExecutor(),
  "muse-web": new MuseWebExecutor(),
  "uc-web": new UcWebExecutor(),
  "veoaifree-web": new VeoAiFreeWebExecutor(),
  "bedrock-xai": new BedrockExecutor(),
  azure: new AzureExecutor(),
  "gemini-cli": new GeminiCLIExecutor(),
  github: new GithubExecutor(),
  iflow: new IFlowExecutor(),
  qoder: new QoderExecutor(),
  kiro: new KiroExecutor(),
  kimchi: new KimchiExecutor(),
  codex: new CodexExecutor(),
  cursor: new CursorExecutor(),
  cu: new CursorExecutor(), // Alias for cursor
  vertex: new VertexExecutor("vertex"),
  "vertex-partner": new VertexExecutor("vertex-partner"),
  opencode: new OpenCodeExecutor(),
  "opencode-go": new OpenCodeGoExecutor(),
  ocg: new OpenCodeGoExecutor(), // Alias for opencode-go
  "grok-web": new GrokWebExecutor(),
  "grok-cli": new GrokCliExecutor(),
  gcli: new GrokCliExecutor(), // Alias
  gb: new GrokCliExecutor(), // Alias (Grok Build)
  "perplexity-web": new PerplexityWebExecutor(),
  "ollama-local": new OllamaLocalExecutor(),
  commandcode: new CommandCodeExecutor(),
  "xiaomi-tokenplan": new XiaomiTokenplanExecutor(),
  "mimo-free": new MimoFreeExecutor(),
  mmf: new MimoFreeExecutor(), // Alias for mimo-free
  freebuff: new FreebuffExecutor(),
  fb: new FreebuffExecutor(), // Alias for freebuff
  "codebuddy-cn": new CodeBuddyFamilyExecutor("codebuddy-cn"),
  "codebuddy-intl": new CodeBuddyFamilyExecutor("codebuddy-intl"),
  "workbuddy-cn": new CodeBuddyFamilyExecutor("workbuddy-cn"),
  "workbuddy-intl": new CodeBuddyFamilyExecutor("workbuddy-intl"),
  trae: new TraeExecutor(),
  zed: new ZedExecutor(),
  windsurf: new WindsurfExecutor(),
  "devin-cli": new DevinCliExecutor(),
  "zcode-plan": new ZcodePlanExecutor(),
  claude: new ClaudeExecutor(),
  mistral: new MistralExecutor(),
  "google-ai-plan": new GoogleAiPlanExecutor(),
  gaip: new GoogleAiPlanExecutor(),
  "free-pi": new FreePiExecutor(),
  fp: new FreePiExecutor(),
};

const defaultCache = new Map();

export function getExecutor(provider) {
  if (executors[provider]) return executors[provider];
  if (!defaultCache.has(provider)) defaultCache.set(provider, new DefaultExecutor(provider));
  return defaultCache.get(provider);
}

export function hasSpecializedExecutor(provider) {
  return !!executors[provider];
}

export { BaseExecutor } from "./base.js";
export { AntigravityExecutor } from "./antigravity.js";
export { AzureExecutor } from "./azure.js";
export { GeminiCLIExecutor } from "./gemini-cli.js";
export { GithubExecutor } from "./github.js";
export { IFlowExecutor } from "./iflow.js";
export { QoderExecutor } from "./qoder.js";
export { KiroExecutor } from "./kiro.js";
export { KimchiExecutor } from "./kimchi.js";
export { CodexExecutor } from "./codex.js";
export { CursorExecutor } from "./cursor.js";
export { VertexExecutor } from "./vertex.js";
export { DefaultExecutor } from "./default.js";
export { ClaudeExecutor } from "./claude.js";
export { MistralExecutor } from "./mistral.js";
export { GoogleAiPlanExecutor } from "./google-ai-plan.js";
export { OpenCodeExecutor } from "./opencode.js";
export { GrokWebExecutor } from "./grok-web.js";
export { GrokCliExecutor } from "./grok-cli.js";
export { PerplexityWebExecutor } from "./perplexity-web.js";
export { OllamaLocalExecutor } from "./ollama-local.js";
export { CommandCodeExecutor } from "./commandcode.js";
export { XiaomiTokenplanExecutor } from "./xiaomi-tokenplan.js";
export { MimoFreeExecutor } from "./mimo-free.js";
export { FreebuffExecutor } from "./freebuff.js";
export { CodeBuddyFamilyExecutor } from "./codebuddy-family.js";
export { CODEBUDDY_PROFILES, profileFor } from "../shared/codebuddy/profiles.js";
export { default as TraeExecutor } from "./trae.js";
export { default as ZedExecutor } from "./zed.js";
export { default as WindsurfExecutor } from "./windsurf.js";
export { DevinCliExecutor } from "./devin-cli.js";
export { ZcodePlanExecutor };
