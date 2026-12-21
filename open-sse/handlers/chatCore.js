import { detectFormat, getTargetFormat, resolveTransport } from "../services/provider.js";
import { fmtDur } from "../utils/logfmt.js";
import { translateRequest } from "../transformer/translator/index.js";
import { applyThinking, extractThinking, stripThinkingSuffix } from "../transformer/translator/concerns/thinkingUnified.js";
import { FORMATS } from "../transformer/translator/formats.js";
import { normalizeClaudePassthrough, anchorClaudeCache } from "../transformer/translator/formats/claude.js";
import { createStreamController } from "../utils/streamHandler.js";
import { refreshWithRetry } from "../services/tokenRefresh.js";
import { createRequestLogger } from "../utils/requestLogger.js";
import { getModelTargetFormat, getModelSupportedFormats, getModelStrip, getModelUpstreamId, getModelType, PROVIDER_ID_TO_ALIAS } from "../config/providerModels.js";
import { PROVIDERS } from "../config/providers.js";
import { createErrorResult, parseUpstreamError, formatProviderError } from "../utils/error.js";
import { HTTP_STATUS, TOKEN_SAVER_HEADER } from "../config/runtimeConfig.js";
import { handleBypassRequest } from "../utils/bypassHandler.js";
import { trackPendingRequest, appendRequestLog, saveRequestDetail } from "@/lib/usageDb.js";
import {
  resolveGuardrail,
  applyPromptStack,
  applyScriptStack,
  scanInboundBody,
  scanOutboundPayload,
  auditDecision,
  BLOCK_STATUS,
  BLOCKED_INBOUND,
  BLOCKED_OUTBOUND,
} from "@/lib/guardrails/pipeline.js";
import { getExecutor } from "../executors/index.js";
import { supportsGrokCliReasoningEffort } from "../config/grokCli.js";
import { buildRequestDetail, extractRequestConfig } from "./chatCore/requestDetail.js";
import { handleForcedSSEToJson } from "./chatCore/sseToJsonHandler.js";
import { handleNonStreamingResponse } from "./chatCore/nonStreamingHandler.js";
import { handleStreamingResponse, buildOnStreamComplete } from "./chatCore/streamingHandler.js";
import { withSseHeartbeat } from "../utils/sseHeartbeat.js";
import { detectClientTool, isNativePassthrough } from "../utils/clientDetector.js";
import { dedupeTools } from "../utils/toolDeduper.js";
import { detectLoop } from "../utils/loopGuard.js"; // W3 — loop discipline
import { injectCaveman } from "../rtk/caveman.js";
import { injectPonytail } from "../rtk/ponytail.js";
import { injectADHD } from "../rtk/adhd.js";
import { injectTerminationPrompt, injectToolProtocolPrompt, needsTerminationPrompt } from "../rtk/terminationPrompt.js"; // W3 — loop discipline
import { applyUserInjectors } from "../rtk/userInjectors.js"; // v0.9.19 — operator injectors
import { compressMessages, formatRtkLog } from "../rtk/index.js";
import { compressWithHeadroom, formatHeadroomLog, formatHeadroomSizeLog, isHeadroomPhantomSavings } from "../rtk/headroom.js";
import * as keeperLog from "../../src/sse/utils/logger.js";
import { compressWithPxpipe } from "../rtk/pxpipe.js";
import { getCapabilitiesForModel } from "../providers/capabilities.js";
import { stripUnsupportedModalities } from "../transformer/translator/concerns/modality.js";
import { defaultClaudeToolType, shouldDefaultClaudeToolType } from "../transformer/translator/concerns/toolCall.js";
import { prefetchRemoteImages } from "../transformer/translator/concerns/prefetch.js";
import { resolveSessionId } from "../utils/sessionManager.js";

// ---------------------------------------------------------------------------
// W3 · Loop discipline (ported from VansRouter, sibling-harbor-ports §3.1 rows 1-2)
// `detectLoop` + `injectTerminationPrompt`/`injectToolProtocolPrompt` are wired
// at the same seam as the RTK injectors below (after compression, before
// dispatch). Both are pure/additive; `needsTerminationPrompt` keeps the
// termination prompt Kimi-only so a non-Kimi model receives nothing.
// ---------------------------------------------------------------------------
const TOOL_PROTOCOL_PROMPT_PROVIDERS = new Set(["kimchi", "nvidia"]);

function extractToolNames(tools) {
  if (!Array.isArray(tools)) return [];
  return tools
    .map((tool) => tool?.function?.name || tool?.name)
    .filter((name) => typeof name === "string" && name.trim());
}

/**
 * Loop guard: detect repeated tool_call patterns in the translated conversation
 * history and, when found, append a stop-and-summarize `[ROUTER NOTE: ...]`
 * hint to the last user/tool message (or the last assistant message for a
 * text-only loop). Stateless — reads `translatedBody.messages` only. Idempotent:
 * a hint already present is not re-appended. Returns true when a hint fired.
 */
export function applyLoopGuard(translatedBody, finalFormat, provider, model, log) {
  const loopCheck = detectLoop(translatedBody);
  if (!loopCheck.detected) return false;
  injectTerminationPrompt(translatedBody, finalFormat);
  const msgs = translatedBody?.messages;
  if (Array.isArray(msgs)) {
    let target = null;
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m && (m.role === "user" || m.role === "tool")) {
        target = m;
        break;
      }
      // Text-only loop: last message is assistant (no user/tool after it).
      // Append the hint to the last assistant message so the model sees the
      // correction on its own repeated output.
      if (m && m.role === "assistant" && i === msgs.length - 1) {
        target = m;
        break;
      }
    }
    if (target) {
      const hint = `\n\n[ROUTER NOTE: ${loopCheck.hint}]`;
      if (typeof target.content === "string") {
        if (!target.content.includes("[ROUTER NOTE:")) target.content += hint;
      } else if (Array.isArray(target.content)) {
        if (!target.content.some((p) => p.text && p.text.includes("[ROUTER NOTE:"))) {
          target.content.push({ type: "text", text: hint });
        }
      } else {
        target.content = hint.trimStart();
      }
    }
  }
  log?.warn?.("LOOPGUARD", `a loop in the current — a hint steers ${provider}/${model} back`);
  return true;
}

/**
 * Core chat handler - shared between SSE and Worker
 * @param {object} options.body - Request body
 * @param {object} options.modelInfo - { provider, model }
 * @param {object} options.credentials - Provider credentials
 * @param {string} options.sourceFormatOverride - Override detected source format (e.g. "openai-responses")
 */
/**
 * Remove translator-internal continuity fields from the outbound upstream
 * body. The Responses→Chat request translator stashes reasoning
 * `encrypted_content` on assistant messages so a later openai→responses
 * round-trip can restore the store=false continuity blob; that stash must
 * never reach an upstream provider. Chat-native proxies reject the unknown
 * assistant-message field and answer every turn with a literal "400" body
 * (observed with multi-turn Codex sessions via OpenAI-compatible nodes).
 */
export function stripContinuityFields(body) {
  if (!body || !Array.isArray(body.messages)) return body;
  for (const msg of body.messages) {
    if (msg && typeof msg === "object") {
      delete msg.encrypted_content;
      delete msg.reasoning_encrypted_content;
    }
  }
  return body;
}

/**
 * Reduce a proxy/relay URL to `scheme://host:port` for a log line.
 *
 * Extracted from what the connectionProxyUrl branch of the PROXY log did inline, so
 * both branches of one log statement now share one law — the relay branch used to
 * print its URL raw while this one masked it.
 *
 * The one deliberate behaviour change: an unparseable URL returns `[unparseable]`
 * instead of the raw string. The inline version kept raw on a parse failure, which
 * is backwards for a masker — a URL that fails to parse is exactly the one whose
 * contents are least understood, and userinfo credentials (`https://user:pass@host`)
 * are legal URL syntax that this reduction is meant to strip.
 *
 * @param {string} raw
 * @returns {string} `scheme://host[:port]`, or `[unparseable]`, or "" for empty input
 */
export function maskUrlForLog(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return "";
  try {
    const parsed = new URL(value);
    const host = parsed.hostname || "";
    const port = parsed.port ? `:${parsed.port}` : "";
    const protocol = parsed.protocol || "http:";
    // An empty host means the URL parsed to something with no authority — printing
    // the original would defeat the reduction.
    return host ? `${protocol}//${host}${port}` : "[unparseable]";
  } catch {
    return "[unparseable]";
  }
}

export async function handleChatCore({ body, modelInfo, credentials, log, onCredentialsRefreshed, onRequestSuccess, onDisconnect, clientRawRequest, connectionId, userAgent, apiKey, ccFilterNaming, rtkEnabled, headroomEnabled, headroomUrl, headroomCompressUserMessages, headroomTimeoutMs, cavemanEnabled, cavemanLevel, ponytailEnabled, ponytailLevel, adhdEnabled, adhdLevel, pxpipeEnabled, pxpipeMinChars, pxpipeTimeoutMs, pxpipeTransform, onPxpipeEvent, sourceFormatOverride, providerThinking, userInjectors = null, combo = null, loopGuardEnabled = true }) {
  const { provider, model } = modelInfo;
  const requestStartTime = Date.now();
  // Stable per-session color so all lines of one CLI conversation share a tag
  const sessionSeed = (() => {
    try {
      return resolveSessionId({ headers: clientRawRequest?.headers, body, connectionId, scope: provider });
    } catch {
      return connectionId || "";
    }
  })();
  const reqTag = log?.tagForSession ? log.tagForSession(sessionSeed) : (log?.nextTag ? log.nextTag() : "");

  const sourceFormat = sourceFormatOverride || detectFormat(body);

  // Check for bypass patterns (warmup, skip, cc naming)
  const bypassResponse = handleBypassRequest(body, model, userAgent, ccFilterNaming);
  if (bypassResponse) return bypassResponse;

  const alias = PROVIDER_ID_TO_ALIAS[provider] || provider;
  const modelTargetFormat = getModelTargetFormat(alias, model);
  // Multi-endpoint providers: pick transport matching sourceFormat → zero translation.
  // Per-model guard: only use the transport when the model declares support for that
  // sourceFormat — opencode-go models differ in endpoint support (kimi/glm only do
  // /chat/completions), so without this guard a claude-format request would wrongly
  // route kimi to /messages.
  const modelSupportedFormats = getModelSupportedFormats(alias, model);
  const runtimeTransport = resolveTransport(provider, sourceFormat);
  // Per-model guard: when a model declares supportedFormats, only use the
  // sourceFormat-matched transport if that format is declared (opencode-go models
  // differ — kimi/glm only do /chat/completions). Undeclared models keep the
  // upstream default (use the transport), preserving behavior for glm/deepseek/...
  const useTransport = (!modelSupportedFormats || modelSupportedFormats.includes(sourceFormat)) ? runtimeTransport : null;
  // A source-format-matched endpoint keeps the request lossless. Prefer it
  // over a model-level targetFormat, which is only the fallback for clients
  // whose wire format has no supported transport (for example MiniMax-M3:
  // OpenAI clients should stay on /chat/completions; other clients can fall
  // back to its declared Claude target).
  // (ported from upstream 9router 28d00577 — ADR-004 M1: flips the precedence
  // Vela inherited so a matched transport is never overridden by a model-level
  // Claude target that would force a needless OpenAI→Claude translation.)
  const targetFormat = useTransport?.format || modelTargetFormat || getTargetFormat(provider, credentials);
  if (useTransport && credentials) credentials.runtimeTransport = useTransport;
  // The mirror case: no source-format transport matched, so the model's own
  // targetFormat drives the body — and the endpoint must follow the body, or a
  // Responses-shaped payload lands on /chat/completions (opencode-go muse-spark,
  // the upstream #3819/#3820 wound). Only a transport that actually exists for
  // that format is used; every other provider is left exactly as it was.
  else if (credentials && targetFormat) {
    const targetTransport = resolveTransport(provider, targetFormat);
    if (targetTransport) credentials.runtimeTransport = targetTransport;
  }
  const stripList = getModelStrip(alias, model);
  const upstreamModel = getModelUpstreamId(alias, model, body);

  // Inject provider-level thinking config override (only if client hasn't set)
  // on/off → extended type (body.thinking), none/low/medium/high → effort type (body.reasoning_effort)
  if (providerThinking?.mode && providerThinking.mode !== "auto") {
    const mode = providerThinking.mode;
    if (mode === "on" && !body.thinking) {
      keeperLog.info("CHAT", "Injecting provider-level thinking config override: on");
      body = { ...body, thinking: { type: "enabled", budget_tokens: 10000 } };
    } else if (mode === "off" && !body.thinking) {
      body = { ...body, thinking: { type: "disabled" } };
    } else if (!body.reasoning_effort) {
      body = { ...body, reasoning_effort: mode };
    }
  }

  const clientRequestedStreaming = body.stream === true || sourceFormat === FORMATS.ANTIGRAVITY || sourceFormat === FORMATS.GEMINI || sourceFormat === FORMATS.GEMINI_CLI;
  const providerRequiresStreaming = PROVIDERS[provider]?.forceStream === true;
  let stream = providerRequiresStreaming ? true : (body.stream !== false);

  // Image generation models require non-streaming (Google v1internal:generateContent)
  const modelType = getModelType(alias, model);
  const isImageGenModel = modelType === "imageGen" || /image|imagen|image-generation/i.test(model);
  if (isImageGenModel && (provider === "antigravity" || provider === "gemini-cli")) {
    stream = false;
  }

  // DeepSeek-TUI: interactive TUI panel sends stream:true and needs SSE.
  // Non-interactive mode (-p flag) sends without stream and can't parse SSE.
  // Only force non-streaming when client didn't explicitly request it.
  const detectedTool = detectClientTool(clientRawRequest?.headers || {}, body);
  if (detectedTool === "deepseek-tui" && body.stream !== true) stream = false;

  // Check client Accept header preference for non-streaming requests
  // This fixes AI SDK compatibility where clients send Accept: application/json
  const acceptHeader = clientRawRequest?.headers?.accept || "";
  const clientPrefersJson = acceptHeader.includes("application/json");
  const clientPrefersSSE = acceptHeader.includes("text/event-stream");
  if (clientPrefersJson && !clientPrefersSSE && body.stream !== true && !providerRequiresStreaming) {
    stream = false;
  }

  const reqLogger = await createRequestLogger(sourceFormat, targetFormat, model);
  if (clientRawRequest) reqLogger.logClientRawRequest(clientRawRequest.endpoint, clientRawRequest.body, clientRawRequest.headers);
  reqLogger.logRawRequest(body);
  log?.debug?.("FORMAT", `${sourceFormat} → ${targetFormat} | stream=${stream}`);

  // Native passthrough: CLI tool and provider are the same ecosystem
  // Skip all translation/normalization — only model and Bearer are swapped
  const clientTool = detectClientTool(clientRawRequest?.headers || {}, body);
  const passthrough = isNativePassthrough(clientTool, provider);

  // Expose raw client headers to translators/executors for session-id resolution
  if (credentials) credentials.rawHeaders = clientRawRequest?.headers || {};

  // Auto-strip media blocks the model can't read (vision/audio/pdf) before translation.
  if (!passthrough) {
    const caps = getCapabilitiesForModel(provider, model);
    if (stripUnsupportedModalities(body, sourceFormat, caps)) {
      log?.debug?.("MODALITY", `stripped unsupported media for ${provider}/${model}`);
    }
    // Convert remote image URLs to base64 for targets that can't fetch URLs.
    try {
      const n = await prefetchRemoteImages(body, sourceFormat, targetFormat, { signal: undefined });
      if (n > 0) log?.debug?.("MODALITY", `prefetched ${n} remote image(s) for ${targetFormat}`);
    } catch (e) { log?.warn?.("MODALITY", `image prefetch failed: ${e.message}`); }
  }

  let translatedBody;
  let toolNameMap;
  let customToolNames;
  if (passthrough) {
    log?.debug?.("PASSTHROUGH", `${clientTool} → ${provider} | native lossless`);
    translatedBody = { ...body, model: stripThinkingSuffix(upstreamModel) };
    if (provider === "codex") {
      const suffixThinking = {};
      applyThinking(sourceFormat, upstreamModel, suffixThinking, provider);
      if (suffixThinking.reasoning_effort) {
        const reasoning = translatedBody.reasoning;
        translatedBody.reasoning = {
          ...(reasoning && typeof reasoning === "object" && !Array.isArray(reasoning) ? reasoning : {}),
          effort: suffixThinking.reasoning_effort,
        };
        delete translatedBody.reasoning_effort;
      }
    }
    // Normalize newer Cowork/CC beta shapes (adaptive thinking, mid-conversation system) the API rejects
    if (clientTool === "claude") normalizeClaudePassthrough(translatedBody, translatedBody.model);
  } else {
    translatedBody = translateRequest(sourceFormat, targetFormat, upstreamModel, body, stream, credentials, provider, reqLogger, stripList, connectionId, clientTool);
    if (!translatedBody) {
      trackPendingRequest(model, provider, connectionId, false, true);
      return createErrorResult(HTTP_STATUS.BAD_REQUEST, `Failed to translate request for ${sourceFormat} → ${targetFormat}`);
    }
    toolNameMap = translatedBody._toolNameMap;
    delete translatedBody._toolNameMap;
    customToolNames = translatedBody._customToolNames;
    delete translatedBody._customToolNames;
    translatedBody.model = stripThinkingSuffix(upstreamModel);
    stripContinuityFields(translatedBody);
  }

  // Dedupe duplicate built-in tools when equivalent MCP tools are present (Claude clients only).
  if (clientTool === "claude" && Array.isArray(translatedBody.tools)) {
    const { tools: deduped, stripped } = dedupeTools(translatedBody.tools);
    if (stripped.length > 0) {
      translatedBody.tools = deduped;
      log?.debug?.("TOOLDEDUP", `stripped ${stripped.length}: ${stripped.slice(0, 3).join(", ")}${stripped.length > 3 ? "..." : ""}`);
    }
  }

  // Token savers: applied at the final body just before dispatch
  // Covers both passthrough (source shape) and translated (target shape) flows
  const finalFormat = passthrough ? sourceFormat : targetFormat;

  // Request line: one correlated summary (fmt + thinking + counts + account)
  if (log?.line) {
    const clientModel = clientRawRequest?.body?.model || `${provider}/${model}`;
    const msgN = translatedBody.messages?.length || translatedBody.input?.length || translatedBody.contents?.length || body.messages?.length || body.input?.length || 0;
    const toolN = translatedBody.tools?.length || body.tools?.length || 0;
    const fmtStr = passthrough ? `fmt ${sourceFormat} (passthrough)` : `fmt ${sourceFormat}→${targetFormat}`;
    const showThinking = provider !== "grok-cli" || supportsGrokCliReasoningEffort(model);
    const think = showThinking ? log.fmtThink?.(extractThinking(translatedBody)) : null;
    const acc = credentials?.connectionName || credentials?.connectionId?.slice(0, 8) || "-";
    const parts = [
      `set sail ${clientModel} → ${provider}/${model}`,
      fmtStr,
      stream ? "stream" : "json",
      `${msgN} msg`,
    ];
    if (toolN) parts.push(`${toolN} tools`);
    if (think) parts.push(`mind ${think}`);
    parts.push(`acct ${acc}`);
    log.line(reqTag, "▶", parts.join(" · "));
  }

  // TTS models don't support tool messages/function calling
  if (getModelType(alias, model) === "tts" && translatedBody.messages) {
    translatedBody.messages = translatedBody.messages.filter(msg => msg.role !== "tool");
    delete translatedBody.tools;
  }

  // Claude tool schema requires `type` to be explicitly set; strict gateways (e.g., MiniMax)
  // reject legacy payloads that omit it with HTTP 400. Default to "custom" when missing
  // (ported from upstream 9router — W2, v0.9.48; provider-scoped by ADR-004 wound-1 —
  // the unconditional default broke DeepSeek's typeless Anthropic endpoint, upstream #3905).
  if (shouldDefaultClaudeToolType(provider, finalFormat, translatedBody.tools, PROVIDERS)) {
    translatedBody.tools = defaultClaudeToolType(translatedBody.tools);
  }

  // Per-request opt-out: client can bypass all token savers via header
  const tokenSaverEnabled = clientRawRequest?.headers?.[TOKEN_SAVER_HEADER]?.toLowerCase() !== "off";

  // RTK: compress tool_result content
  const rtkStats = compressMessages(translatedBody, tokenSaverEnabled && rtkEnabled);
  const rtkLine = formatRtkLog(rtkStats);
  if (rtkLine && log?.line) log.line(reqTag, "⚙", rtkLine);
  else if (rtkLine) keeperLog.info("STREAM", rtkLine);

  // Headroom: optional external proxy compression; fail open if proxy is absent.
  const headroomDiagnostics = {};
  const headroomStats = await compressWithHeadroom(translatedBody, { enabled: tokenSaverEnabled && headroomEnabled, url: headroomUrl, model: upstreamModel, format: finalFormat, compressUserMessages: headroomCompressUserMessages, timeoutMs: headroomTimeoutMs, diagnostics: headroomDiagnostics });
  const headroomLine = formatHeadroomLog(headroomStats);
  const headroomSizeLine = formatHeadroomSizeLog(headroomDiagnostics);
  if (headroomLine) {
    log?.info?.("HEADROOM", `combed ${headroomLine}${headroomSizeLine ? ` · ${headroomSizeLine}` : ""}`);
    if (isHeadroomPhantomSavings(headroomStats, headroomDiagnostics)) {
      log?.warn?.("HEADROOM", `phantom combs — the wire shrank <5% though tokens moved; the provider may bill near-full size · ${formatHeadroomSizeLog(headroomDiagnostics)}`);
    }
  } else if (tokenSaverEnabled && headroomEnabled) log?.warn?.("HEADROOM", `stood down · ${headroomDiagnostics.reason || "compression unavailable"}${headroomDiagnostics.endpoint ? ` · ${headroomDiagnostics.endpoint}` : ""}`);

  // Token-saver flags accumulator for the single "⚙" log line below.
  const xf = [];

  // Caveman: inject terse-style system prompt
  if (tokenSaverEnabled && cavemanEnabled && cavemanLevel) {
    injectCaveman(translatedBody, finalFormat, cavemanLevel);
    xf.push(`CAVEMAN:${cavemanLevel}`);
  }

  // Ponytail: inject lazy-senior-dev system prompt
  if (tokenSaverEnabled && ponytailEnabled && ponytailLevel) {
    injectPonytail(translatedBody, finalFormat, ponytailLevel);
    xf.push(`PONYTAIL:${ponytailLevel}`);
  }
  // ADHD: action-first output style, injected last among the style prompts.
  if (tokenSaverEnabled && adhdEnabled && adhdLevel) {
    injectADHD(translatedBody, finalFormat, adhdLevel);
    xf.push(`ADHD:${adhdLevel}`);
  }
  // W3 · Loop discipline — after RTK compression, before dispatch.
  // Tool-protocol notice for providers that leak tool intent into content.
  if (TOOL_PROTOCOL_PROMPT_PROVIDERS.has(provider)) {
    injectToolProtocolPrompt(translatedBody, finalFormat, extractToolNames(translatedBody.tools));
    xf.push(`TOOLPROTO:${provider}`);
  }
  // Repetition guard: a detected loop injects the termination contract and a
  // `[ROUTER NOTE: ...]` hint on the outgoing messages.
  if (loopGuardEnabled && applyLoopGuard(translatedBody, finalFormat, provider, model, log)) {
    xf.push("LOOPGUARD");
  }
  // Kimi-gated termination contract — a non-Kimi model receives nothing.
  if (needsTerminationPrompt(provider, model)) {
    injectTerminationPrompt(translatedBody, finalFormat);
    xf.push(`TERMINATION:${provider}`);
  }

  // User-defined prompt injectors (v0.9.19 → v0.9.23): operator-configured
  // named prompts, applied last so they layer over the built-in savers.
  // v2: live-context variables ({{model}}, {{requestId}}, {{date}}...) and
  // per-request custom-var overrides (x-vela-inject-var-<name> headers).
  if (Array.isArray(userInjectors) && userInjectors.length > 0) {
    const injCount = applyUserInjectors(translatedBody, finalFormat, {
      injectors: userInjectors,
      kind: "llm",
      log,
      ctx: {
        model: upstreamModel != null ? upstreamModel : (modelInfo?.id || modelInfo?.name || ""),
        keyPrefix: apiKey ? String(apiKey).slice(0, 7) : "",
        requestId: connectionId || "",
        userAgent: userAgent || "",
        headers: clientRawRequest?.headers || null,
      },
    });
    if (injCount > 0) xf.push(`INJECT:${injCount}`);
  }

  // PXPIPE: image bulky context (Claude-format bodies only), last saver before dispatch
  let pxpipeSummary = null;
  if (pxpipeEnabled) {
    const pxpipeResult = await compressWithPxpipe(translatedBody, {
      enabled: true, format: finalFormat, model: upstreamModel,
      minChars: pxpipeMinChars, timeoutMs: pxpipeTimeoutMs, transform: pxpipeTransform,
    });
    pxpipeSummary = pxpipeResult.summary;
    if (pxpipeResult.body) translatedBody = pxpipeResult.body;
    if (pxpipeSummary?.applied) xf.push(`PXPIPE:${pxpipeSummary.imageCount}img`);
    try { onPxpipeEvent?.({ provider, model, ...pxpipeSummary }); } catch { /* stats must not break requests */ }
  }

  if (xf.length && log?.line) log.line(reqTag, "⚙", `rigged · ${xf.join(" · ")}`);

  // Pin cache breakpoints to the final body — every saver above can reshape
  // system/tools/messages, and a stale anchor costs a full prefix rewrite.
  if (passthrough && clientTool === "claude") anchorClaudeCache(translatedBody);

  // GUARDRAILS — INBOUND TAP (ported from 9router-go `internal/guardrails`).
  //
  // Scans the body that is about to cross the boundary — after every saver,
  // after injectors, after pxpipe — because that final body is what the
  // provider will actually read. A block returns 400 and never dispatches;
  // a mask hands the executor the rewritten body; warn/log_only record the
  // finding and leave the bytes untouched. The whole tap is fail-open: a
  // policy table that cannot be read must not take the harbor down.
  let inboundGuardrail = null;
  try {
    inboundGuardrail = await resolveGuardrail({ provider, model, chain: combo, apiKey, direction: "inbound" });
    if (inboundGuardrail) {
      const decision = scanInboundBody(inboundGuardrail, translatedBody);
      if (decision.findings.length) {
        auditDecision({ guardrail: inboundGuardrail, decision, direction: "inbound", provider, model, connectionId });
      }
      if (decision.action === "block") {
        appendRequestLog({ model, provider, connectionId, status: `BLOCKED ${HTTP_STATUS.BAD_REQUEST}` }).catch(() => {});
        if (log?.errorLine) log.errorLine(reqTag, "🛡", `guardrail blocked request · ${provider}/${model} · ${decision.findings.length} finding(s)`);
        return createErrorResult(HTTP_STATUS.BAD_REQUEST, BLOCKED_INBOUND);
      }
      if (decision.mutated) {
        translatedBody = decision.value;
        if (log?.line) log.line(reqTag, "🛡", `guardrail masked ${decision.findings.length} value(s) · ${provider}/${model}`);
      }
    }
    // GROUPED PASS (Pro's stacked content) — applied only after a decision that
    // is not a block, so the scan judged the operator's own text and the
    // harbor's prompts are never what a detector reads. Every matching
    // enabled policy stacks in order global → apikey → model.
    if (inboundGuardrail?.promptStack?.length) {
      const stacked = applyPromptStack(inboundGuardrail, translatedBody, finalFormat);
      if (stacked > 0 && log?.line) log.line(reqTag, "🛡", `guardrail stacked ${stacked} prompt(s) · ${provider}/${model}`);
    }
    // GROUPED SCRIPT PASS (027) — a script policy inserts fake history instead
    // of system text. It lands here, after the scan/mask, so the detector judged
    // the operator's request and not the script's words, and before dispatch so
    // the provider reads the turns. Scripts never refuse; they only add turns.
    if (inboundGuardrail?.scriptStack?.length) {
      const scripted = applyScriptStack(inboundGuardrail, translatedBody, finalFormat, {
        model: upstreamModel != null ? upstreamModel : (modelInfo?.id || modelInfo?.name || ""),
        kind: "llm",
        requestId: connectionId || "",
        userAgent: userAgent || "",
        headers: clientRawRequest?.headers || null,
      });
      if (scripted > 0 && log?.line) log.line(reqTag, "🛡", `guardrail scripted ${scripted} turn stack(s) · ${provider}/${model}`);
    }
  } catch { /* fail-open: guardrails never break a request */ }

  const executor = getExecutor(provider);
  trackPendingRequest(model, provider, connectionId, true);
  appendRequestLog({ model, provider, connectionId, status: "PENDING" }).catch(() => { });

  const msgCount = translatedBody.messages?.length || translatedBody.input?.length || translatedBody.contents?.length || translatedBody.request?.contents?.length || 0;
  log?.debug?.("REQUEST", `${provider.toUpperCase()} | ${model} | ${msgCount} msgs`);

  const streamController = createStreamController({
    onDisconnect: (reason) => {
      trackPendingRequest(model, provider, connectionId, false);
      if (onDisconnect) onDisconnect(reason);
    },
    onError: () => trackPendingRequest(model, provider, connectionId, false),
    log, provider, model, reqTag
  });

  // One of FOUR hand-built proxyOptions literals in the house. The other six payload sites
  // call buildProxyOptionsPayload (connectionProxy.js:64), which carries the full census.
  // Ten sites total. Every number here was MEASURED at v0.9.45, and two earlier drafts of
  // this comment were wrong in opposite directions — one said "the tenth and only
  // hand-built literal" with "nine call the builder" (the builder has six callers, and
  // this is not the only literal), a correction then said "eight sites, two literals"
  // (which undercounted, by missing two egress probes in files this tide never touched).
  // Re-count before editing this sentence; see the census comment for the exact greps.
  //
  // The other three literals:
  //   • providers/[id]/test/testUtils.js:488 — hand-built for the OPPOSITE reason: it
  //     deliberately omits fields including strictProxy, and sets no vercelRelayUrl, so it
  //     cannot reach a relay at all.
  //   • poolEgressProbe.js:70 and proxyFleet.js:655/:660 — both pass `url:` rather than
  //     `vercelRelayUrl:`, so they never enter the relay branch of proxyAwareFetch and
  //     carry no secret. Pre-existing, untouched by §5.2, and recorded in the CHANGELOG as
  //     an owed item rather than claimed as fixed.
  //
  // This one cannot use the builder because its six fields come from TWO different objects:
  // the four routing fields live on `credentials.providerSpecificData` (that is where
  // auth.js puts them) while relayAuth/relayVersion live on `credentials` itself. The shared
  // builder reads all six from one object, so passing either source here would drop the
  // other half. Merging the two into one argument would mean spreading psd over the
  // credential — which is precisely the leak the top-level channel exists to avoid, because
  // psd is what updateProviderCredentials persists.
  const proxyOptions = {
    connectionProxyEnabled: credentials?.providerSpecificData?.connectionProxyEnabled === true,
    connectionProxyUrl: credentials?.providerSpecificData?.connectionProxyUrl || "",
    connectionNoProxy: credentials?.providerSpecificData?.connectionNoProxy || "",
    vercelRelayUrl: credentials?.providerSpecificData?.vercelRelayUrl || "",
    // §5.2d — read from the credential's TOP LEVEL, never its providerSpecificData.
    // auth.js stamps them there deliberately: that blob is persisted wholesale into
    // the connections row by updateProviderCredentials, so a relay secret stamped
    // into it would be written plaintext to a second table. proxyAwareFetch passes
    // these to relayAuthHeaders, which applies the version gate — a v1 pool gets no
    // header at all, because a v1 relay would forward the secret to the upstream
    // provider.
    relayAuth: typeof credentials?.relayAuth === "string" ? credentials.relayAuth : "",
    relayVersion: Number(credentials?.relayVersion) || 1,
    // The pool's "fail rather than fall back to direct" switch (auth.js stamps it
    // on the credential). The dashboard promises it for the whole pool; without
    // this the chat path — the one carrying most traffic — silently went direct
    // whenever the proxy was down.
    strictProxy: credentials?.providerSpecificData?.connectionProxyStrict === true,
  };

  if (proxyOptions.vercelRelayUrl) {
    const connectionName = credentials?.connectionName || credentials?.connectionId || "unknown";
    const poolId = credentials?.providerSpecificData?.connectionProxyPoolId || "none";
    // Masked to scheme+host+port, the same reduction the connectionProxyUrl branch
    // below has always applied. It was logged raw here while :354 masked the other
    // one — two branches of one log statement with two different laws. A relay URL
    // carries no credential in its userinfo today, so this is not a live leak; it is
    // the asymmetry itself that is the wound, because the next relay URL that does
    // carry one would print it from exactly this line.
    log?.info?.("PROXY", `routed by relay · ${provider}/${model} · conn=${connectionName} · pool=${poolId} · relay=${maskUrlForLog(proxyOptions.vercelRelayUrl)} · v${proxyOptions.relayVersion}${proxyOptions.relayAuth ? "" : " · no-secret"}`);
  } else if (proxyOptions.connectionProxyEnabled && proxyOptions.connectionProxyUrl) {
    const poolId = credentials?.providerSpecificData?.connectionProxyPoolId || "none";
    const connectionName = credentials?.connectionName || credentials?.connectionId || "unknown";
    log?.info?.("PROXY", `routed by proxy · ${provider}/${model} · conn=${connectionName} · pool=${poolId} · url=${maskUrlForLog(proxyOptions.connectionProxyUrl)}`);
  }

  if (proxyOptions.connectionProxyEnabled && proxyOptions.connectionNoProxy) {
    const connectionName = credentials?.connectionName || credentials?.connectionId || "unknown";
    log?.debug?.("PROXY", `direct · ${provider}/${model} · conn=${connectionName} · no_proxy=${proxyOptions.connectionNoProxy}`);
  }

  // Execute request
  let providerResponse, providerUrl, providerHeaders, finalBody;
  // Most executors return their registry format. Cursor AgentService is an
  // exception: it is decoded by the executor into OpenAI-compatible output.
  let providerResponseFormat = targetFormat;
  try {
    const result = await executor.execute({ model, body: translatedBody, stream, credentials, signal: streamController.signal, log, proxyOptions });
    providerResponse = result.response;
    providerUrl = result.url;
    providerHeaders = result.headers;
    finalBody = result.transformedBody;
    providerResponseFormat = result.responseFormat || targetFormat;
    // An executor may rename tools on the wire (opencode conceals the
    // file-search quartet from the free-tier gate) and hand back the map so the
    // client still receives the names it declared.
    if (result.toolNameMap?.size) {
      toolNameMap = new Map([...(toolNameMap || []), ...result.toolNameMap]);
    }
    reqLogger.logTargetRequest(providerUrl, providerHeaders, finalBody);
  } catch (error) {
    trackPendingRequest(model, provider, connectionId, false, true);
    appendRequestLog({ model, provider, connectionId, status: `FAILED ${error.name === "AbortError" ? 499 : HTTP_STATUS.BAD_GATEWAY}` }).catch(() => { });
    saveRequestDetail(buildRequestDetail({
      provider, model, connectionId, combo,
      latency: { ttft: 0, total: Date.now() - requestStartTime },
      tokens: { prompt_tokens: 0, completion_tokens: 0 },
      request: extractRequestConfig(body, stream),
      providerRequest: translatedBody || null,
      response: { error: error.message || String(error), status: error.name === "AbortError" ? 499 : 502, thinking: null },
      pxpipe: pxpipeSummary,
      status: "error"
    })).catch(() => { });

    if (error.name === "AbortError") {
      streamController.handleError(error);
      return createErrorResult(499, "Request aborted");
    }
    const errMsg = formatProviderError(error, provider, model, HTTP_STATUS.BAD_GATEWAY);
    if (log?.errorLine) {
      log.errorLine(reqTag, "✗", `wrecked on the dial · ${provider}/${model} · ${fmtDur(Date.now() - requestStartTime)}\n    ${errMsg}${error.stack ? `\n    ${error.stack}` : ""}`);
    }
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, errMsg);
  }

  // Handle 401/403 - try token refresh (skip for noAuth providers)
  if (!executor.noAuth && (providerResponse.status === HTTP_STATUS.UNAUTHORIZED || providerResponse.status === HTTP_STATUS.FORBIDDEN)) {
    try {
      // Mutate credentials after each successful refresh: rotating refresh_token
      // providers (xAI/grok-cli) issue a new RT on every refresh; without this,
      // refreshWithRetry's 2nd/3rd attempt reuses the already-consumed RT →
      // invalid_grant → auth_failed retryable=false.
      const newCredentials = await refreshWithRetry(async () => {
        const result = await executor.refreshCredentials(credentials, log);
        if (result?.refreshToken && result.refreshToken !== credentials.refreshToken) {
          if (result.accessToken) credentials.accessToken = result.accessToken;
          credentials.refreshToken = result.refreshToken;
        }
        return result;
      }, 3, log);
      if (newCredentials?.accessToken || newCredentials?.copilotToken) {
        if (log?.line) log.line(reqTag, "🔑", `token renewed · ${provider}/${model}`);
        Object.assign(credentials, newCredentials);
        if (onCredentialsRefreshed) {
          try { await onCredentialsRefreshed(newCredentials); } catch (e) { log?.warn?.("TOKEN", `onCredentialsRefreshed failed: ${e.message}`); }
        }
        try {
          const retryResult = await executor.execute({ model, body: translatedBody, stream, credentials, signal: streamController.signal, log, proxyOptions });
          if (retryResult.response.ok) {
            providerResponse = retryResult.response;
            providerUrl = retryResult.url;
            providerResponseFormat = retryResult.responseFormat || targetFormat;
          }
        } catch { log?.warn?.("TOKEN", `${provider.toUpperCase()} | retry after refresh failed`); }
      } else {
        log?.warn?.("TOKEN", `${provider.toUpperCase()} | refresh failed`);
      }
    } catch (e) {
      log?.warn?.("TOKEN", `${provider.toUpperCase()} | refresh threw: ${e.message}`);
    }
  }

  // Provider returned error
  if (!providerResponse.ok) {
    trackPendingRequest(model, provider, connectionId, false, true);
    const { statusCode, message, resetsAtMs } = await parseUpstreamError(providerResponse, executor);
    appendRequestLog({ model, provider, connectionId, status: `FAILED ${statusCode}` }).catch(() => { });
    saveRequestDetail(buildRequestDetail({
      provider, model, connectionId, combo,
      latency: { ttft: 0, total: Date.now() - requestStartTime },
      tokens: { prompt_tokens: 0, completion_tokens: 0 },
      request: extractRequestConfig(body, stream),
      providerRequest: finalBody || translatedBody || null,
      response: { error: message, status: statusCode, thinking: null },
      pxpipe: pxpipeSummary,
      status: "error"
    })).catch(() => { });

    const errMsg = formatProviderError(new Error(message), provider, model, statusCode);
    if (log?.errorLine) {
      const urlStr = providerUrl ? `\n    url ${providerUrl}` : "";
      log.errorLine(reqTag, "✗", `upstream refused ${statusCode} · ${provider}/${model} · ${fmtDur(Date.now() - requestStartTime)}${urlStr}\n    ${errMsg}`);
    }
    reqLogger.logError(new Error(message), finalBody || translatedBody);
    return createErrorResult(statusCode, errMsg, resetsAtMs);
  }

  // Observatory W1-B — RTK savings contract (Gate 14): meta.rtk = {bytesSaved,
  // tokensSavedEst}. bytesSaved comes from compressMessages — BYTES, not tokens.
  // tokensSavedEst is pxpipe's estimate when it applied, else floor(bytesSaved/4)
  // (always labeled estimated downstream). Fail-open: no savings → rtk stays null.
  let rtk = null;
  try {
    const bytesSaved = rtkStats ? Math.max(0, (rtkStats.bytesBefore || 0) - (rtkStats.bytesAfter || 0)) : 0;
    const pxpipeEst = pxpipeSummary?.applied ? Number(pxpipeSummary.tokensSavedEst) || 0 : 0;
    if (bytesSaved > 0 || pxpipeEst > 0) {
      rtk = { bytesSaved, tokensSavedEst: pxpipeEst > 0 ? pxpipeEst : Math.floor(bytesSaved / 4) };
    }
  } catch { /* fail-open: savings never break the request */ }

  // GUARDRAILS — OUTBOUND POLICY, resolved once per request. The response
  // handlers receive the engine in their shared context rather than resolving
  // it themselves, so a buffered answer and a streamed one judge under the
  // same policy. Fail-open: no policy means the response path is untouched.
  let outboundGuardrail = null;
  try {
    outboundGuardrail = await resolveGuardrail({ provider, model, chain: combo, apiKey, direction: "outbound" });
  } catch { /* fail-open */ }

  // W2a (plan §3.2.1) — the pool THIS request actually rode. The credential
  // resolved it at selection time; both names are read with the same `??`
  // chain auth.js uses (the persisted binding on a raw row, the synthesized
  // name on a credential). Never fabricated: no proxy lane → null, and the
  // usage row then carries NULL, which the analytics seam reads as
  // "unattributed" rather than a ''-bucket.
  const poolId = credentials?.providerSpecificData?.proxyPoolId
    ?? credentials?.providerSpecificData?.connectionProxyPoolId
    ?? null;

  // Upstream HTTP status rides the success path (error paths return above and
  // never write usage — the dropped gateway_error stays unobserved by design).
  const sharedCtx = { provider, model, body, stream, translatedBody, finalBody, requestStartTime, connectionId, apiKey, clientRawRequest, onRequestSuccess, pxpipe: pxpipeSummary, rtk, httpStatus: providerResponse.status, reqTag, log, combo, guardrail: outboundGuardrail, poolId };
  const appendLog = (extra) => appendRequestLog({ model, provider, connectionId, ...extra }).catch(() => { });
  const trackDone = () => trackPendingRequest(model, provider, connectionId, false);

  // Provider forced streaming but client wants JSON
  if (!clientRequestedStreaming && providerRequiresStreaming) {
    const result = await handleForcedSSEToJson({ ...sharedCtx, providerResponse, sourceFormat, targetFormat: providerResponseFormat, customToolNames, trackDone, appendLog });
    if (result) {
      streamController.handleComplete();
      return applyBufferedGuard(result, outboundGuardrail, { provider, model, connectionId });
    }
  }

  // True non-streaming response
  if (!stream) {
    const result = await handleNonStreamingResponse({ ...sharedCtx, providerResponse, sourceFormat, targetFormat: providerResponseFormat, reqLogger, toolNameMap, customToolNames, trackDone, appendLog });
    streamController.handleComplete();
    return result;
  }

  // Streaming response
  const { onStreamComplete, streamDetailId } = buildOnStreamComplete({ ...sharedCtx });
  const streamed = handleStreamingResponse({ ...sharedCtx, providerResponse, sourceFormat, targetFormat: providerResponseFormat, userAgent, reqLogger, toolNameMap, customToolNames, streamController, onStreamComplete, streamDetailId });
  const ct = streamed?.response?.headers?.get?.("content-type") || "";
  if (streamed?.success && streamed.response?.body && ct.includes("text/event-stream")) {
    return { ...streamed, response: new Response(withSseHeartbeat(streamed.response.body), { status: streamed.response.status, statusText: streamed.response.statusText, headers: streamed.response.headers }) };
  }
  return streamed;
}

export function isTokenExpiringSoon(expiresAt, bufferMs = 5 * 60 * 1000) {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() - Date.now() < bufferMs;
}

/**
 * Apply the outbound policy to a response that was assembled as JSON by a
 * handler we do not otherwise tap (the coerced SSE → JSON path). A block is
 * still able to become a real 451 here: nothing has been written to the client
 * yet, which is exactly the advantage the buffered half has over a stream.
 */
async function applyBufferedGuard(result, guardrail, { provider, model, connectionId }) {
  if (!guardrail || !result?.success || !result.response) return result;
  try {
    const body = await result.response.clone().json();
    const decision = scanOutboundPayload(guardrail, body);
    if (decision.findings?.length) {
      auditDecision({ guardrail, decision, direction: "outbound", provider, model, connectionId });
    }
    if (decision.action === "block" && decision.findings?.length) {
      return createErrorResult(BLOCK_STATUS, BLOCKED_OUTBOUND);
    }
    if (decision.mutated) {
      return {
        ...result,
        response: new Response(JSON.stringify(decision.value), {
          status: result.response.status,
          headers: result.response.headers,
        }),
      };
    }
  } catch { /* a body we cannot parse is a body we cannot judge — relay it */ }
  return result;
}
