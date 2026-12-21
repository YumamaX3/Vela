import "open-sse/index.js";

import {
  getProviderCredentials,
  markAccountUnavailable,
  clearAccountError,
  extractApiKey,
} from "../services/auth.js";
import { authorizeApiRequest, withKeySlot } from "../services/keyGate.js";
import { getSettings } from "@/lib/localDb";
import { getModelInfo, getComboModels } from "../services/model.js";
import { handleChatCore } from "open-sse/handlers/chatCore.js";
import { metrics } from "@/lib/metrics.js";
import { noteUpstreamError } from "@/lib/errorBurst.js";
import { emitWebhook } from "@/lib/webhooks.js";
import { recordSpan } from "@/lib/tracing.js";
import { DEFAULT_HEADROOM_URL } from "@/lib/headroom/detect";
import { getTransform as getPxpipeTransform } from "@/lib/pxpipe/loader.js";
import { appendPxpipeEvent } from "@/lib/pxpipe/events.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";
import { handleComboChat, handleFusionChat, detectRequiredCapabilities } from "open-sse/services/combo.js";
import { augmentModelsWithCapacityAdapter, withCapacityAdapterStripping, getActiveAdapterStrategy } from "open-sse/services/capacityAdapter.js";
import { handleBypassRequest } from "open-sse/utils/bypassHandler.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { stripModelContextMarker } from "open-sse/utils/modelMarkers.js";
import { detectFormatByEndpoint } from "open-sse/transformer/translator/formats.js";
import * as log from "../utils/logger.js";
import { updateProviderCredentials, checkAndRefreshToken } from "../services/tokenRefresh.js";
import { getProjectIdForConnection } from "open-sse/services/projectId.js";
import { resolveProviderId } from "@/shared/constants/providers.js";
import { resolvePreferredConnection } from "../services/connectionPreference.js";
import "../services/freebuffPreference.js"; // registers the freebuff session-affinity resolver
import { getFallbackRulesRepo } from "@/lib/db/repos/bindFallbackRules.js"; // Seam 2 — operator fallback rules
import { handleAntigravityQuotaError } from "../services/antigravityQuota.js";
import { quotaResetAtMs } from "open-sse/services/zcodePlanQuota.js";
// W6 · Account hygiene (sibling-harbor-ports §3.1 rows 6, 8)
import {
  acquire as acquireAccountSemaphore,
  resolveAccountSemaphoreKey,
  resolveAccountSemaphoreMaxConcurrency,
  deriveProxyBucketHash,
  isSemaphoreCapacityError,
} from "open-sse/services/accountSemaphore.js";
import { cacheClaudeHeaders } from "open-sse/utils/claudeHeaderCache.js";
import { checkAdmission } from "open-sse/services/admissionLimits.js";
import { errorResponse as admissionErrorResponse } from "open-sse/utils/error.js";
import { sumKeyUsage, windowStartDateKey, BUDGET_SCOPES } from "../services/keyGate.js";

/**
 * Resolve an advisory connection preference for (provider, model) — e.g. the
 * freebuff account already holding this model's warm session. Fail-open: any
 * resolver failure returns null and selection proceeds byte-identical to
 * default behavior. Exported for the test seam (handleSingleModelChat is
 * module-private).
 */
export async function resolveConnectionPreference(provider, model) {
  try {
    return await resolvePreferredConnection(resolveProviderId(provider), model);
  } catch {
    return null;
  }
}

/**
 * Handle chat completion request
 * Supports: OpenAI, Claude, Gemini, OpenAI Responses API formats
 * Format detection and translation handled by translator
 */
// Wave D2 close: stamp the keyGate verdict headers onto the client Response.
// One seam for every chat caller: handleChat owns the gate verdict and the
// final Response, so stamping here covers all seven route callers at once.
// Fail-open: a non-Response or headerless verdict passes through untouched.
function stampQuotaHeaders(request, response) {
  try {
    const headers = response?.headers;
    if (!headers || typeof headers.set !== "function") return response;
    const verdictHeaders = request?.__velaVerdictHeaders;
    if (verdictHeaders && typeof verdictHeaders === "object") {
      for (const [k, v] of Object.entries(verdictHeaders)) headers.set(k, String(v));
    }
  } catch { /* stamping never breaks a response */ }
  return response;
}

export async function handleChat(request, clientRawRequest = null) {
  const response = await handleChatInner(request, clientRawRequest);
  // Final guard: no branch may launder undefined to the framework’s route
  // layer, which answers it with an unexplained 500. Name it, log it, answer it.
  if (!response || typeof response !== "object") {
    log.warn("CHAT", "handler produced no response — answering 500 instead of laundering undefined");
    return errorResponse(HTTP_STATUS.SERVER_ERROR, "The gateway produced no response");
  }
  return stampQuotaHeaders(request, response);
}

async function handleChatInner(request, clientRawRequest = null) {
  // Migration 025 — the in-flight slot (maxConcurrentRequests) reserved at
  // gate pass is held until this request's response SETTLES. The body lives
  // in runChat; this wrapper only owns the release, so every return path —
  // and every throw — frees the slot (withKeySlot's both-settle-arms law).
  const ctx = {};
  const gate = await gateChat(request, clientRawRequest, ctx);
  if (!gate.ok) return gate.response;
  return withKeySlot(gate, () => runChat(request, ctx));
}

/** The gate half of handleChat — resolves the key and returns its verdict. */
async function gateChat(request, clientRawRequest, ctx) {
  // A caller that already parsed the body (the semantic-cache route) hands it
  // over on clientRawRequest: trust it and skip the second parse, which held
  // the payload twice. Every other caller passes none and parses here.
  let body = clientRawRequest?.body;
  if (body === undefined) try {
    body = await request.json();
  } catch {
    log.warn("CHAT", "the payload arrived waterlogged — invalid JSON");
    // gateChat's contract is a VERDICT ({ok, response}), not a Response: the
    // caller returns gate.response on failure, and a bare Response's
    // `.response` is undefined — returning it bare launders undefined to Next.
    return { ok: false, response: errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body") };
  }

  // Build clientRawRequest for logging (if not provided)
  if (!clientRawRequest) {
    const url = new URL(request.url);
    clientRawRequest = {
      endpoint: url.pathname,
      body,
      headers: Object.fromEntries(request.headers.entries())
    };
  }
  // W6 · claudeHeaderCache — capture the REAL Claude Code client identity from
  // the inbound request (before any translation) so the executor can forward it
  // upstream in place of the fabricated `claude-cli/<ver>` fingerprint. The
  // cache's allow-list excludes every credential-bearing header, so the API key
  // and any cookie in `clientRawRequest.headers` are never retained. Fail-open:
  // a cold start simply keeps the static fingerprint.
  try {
    cacheClaudeHeaders(clientRawRequest.headers, {
      log: { debug: (msg) => log.debug("CLAUDE", msg) },
    });
  } catch { /* capture must never break a request */ }
  // Claude Code marks a 1M-context request as `<model>[1m]`; the marker matches
  // no combo, alias or provider/model pair, so it must not reach resolution.
  // The capability travels in the anthropic-beta header, forwarded as-is
  // (ported from upstream 9router ee7a9616 — W2, v0.9.48).
  const { model: modelStr, contextMarker } = stripModelContextMarker(body.model);
  if (contextMarker) body.model = modelStr;

  // Request summary is emitted as the unified "▶" line in chatCore (has fmt/thinking/account)

  // Log API key (masked)
  const authHeader = request.headers.get("Authorization");
  const apiKey = extractApiKey(request);
  if (authHeader && apiKey) {
    const masked = log.maskKey(apiKey);
    log.debug("AUTH", `API Key: ${masked}`);
  } else {
    log.debug("AUTH", "no key at the gate · local mode");
  }

  // The gate — identity + model scope in one stage pipeline (plan §3.4).
  // requireApiKey=false passes through; combos gate on ALL members.
  const settings = await getSettings();
  const fallbackRulesRepo = await getFallbackRulesRepo(); // Seam 2 — bound once per request, null ⇒ no rules
  let gate;
  {
    const gateComboModels = await getComboModels(modelStr);
    // allowInternal — chat is the MITM-facing path; the deterministic internal
    // key (isInternal=1, loopback-pinned, hidden from every list) resolves here.
    gate = await authorizeApiRequest(request, { requestModel: modelStr, comboModels: gateComboModels, settings, allowInternal: true, kind: "llm" });
    if (!gate.ok) return gate;
    // Wave E3 admission pre-flight: context window plus token-budget reservation.
    // Fail-open on unknown models inside checkAdmission; infrastructure errors here never refuse traffic.
    try {
      let tokensUsedToday = 0;
      const keyRow = gate.key;
      if (keyRow?.tokenBudgetDaily) {
        const scope = BUDGET_SCOPES.includes(keyRow.budgetScope) ? keyRow.budgetScope : "daily";
        tokensUsedToday = (await sumKeyUsage(keyRow.keyId, windowStartDateKey(scope)))?.tokens ?? 0;
      }
      const admission = checkAdmission({
        body,
        modelStr,
        key: keyRow,
        tokensUsedToday,
        logInfo: (m) => log.info("ADMISSION", m),
      });
      if (!admission.ok) return { ok: false, response: admissionErrorResponse(admission.status, admission.message) };
    } catch { /* admission must never break a legal request */ }
  }
  // Hand the parsed body, the resolved model/settings, and the masked key
  // identity to the gated body — one parse, one settings read.
  Object.assign(ctx, { body, modelStr, settings, fallbackRulesRepo, clientRawRequest, apiKey });
  try { if (gate?.headers && request) request.__velaVerdictHeaders = gate.headers; } catch { /* best effort */ }
  return gate;
}

/** The gated body of handleChat — everything after gate pass. */
async function runChat(request, ctx) {
  const { body, modelStr, settings, fallbackRulesRepo } = ctx;
  let { clientRawRequest, apiKey } = ctx;
  if (!modelStr) {
    log.warn("CHAT", "no model named — turning the boat away");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing model");
  }

  // Bypass naming/warmup requests before combo rotation to avoid wasting rotation slots
  const userAgent = request?.headers?.get("user-agent") || "";
  const bypassResponse = handleBypassRequest(body, modelStr, userAgent, !!settings.ccFilterNaming);
  if (bypassResponse) return bypassResponse.response || bypassResponse;

  const requiredCapabilities = detectRequiredCapabilities(body);

  // Check if model is a combo (has multiple models with fallback)
  const comboModels = await getComboModels(modelStr);
  if (comboModels) {
    // Check for combo-specific strategy first, fallback to global
    const comboStrategies = settings.comboStrategies || {};
    const comboSpecificStrategy = comboStrategies[modelStr]?.fallbackStrategy;
    const comboStrategy = comboSpecificStrategy || settings.comboStrategy || "fallback";
    const augmentedModels = augmentModelsWithCapacityAdapter(comboModels, requiredCapabilities, settings);
    const adapterAdded = augmentedModels.filter((m) => !comboModels.includes(m));

    if (comboStrategy === "fusion") {
      log.info("CHAT", `the panel convenes "${modelStr}" · ${comboModels.length} models · fusion`);
      return handleFusionChat({
        body,
        models: comboModels,
        handleSingleModel: (b, m, isPanel) => {
          let cleanRawReq = clientRawRequest;
          if (isPanel && clientRawRequest) {
            const { tools, tool_choice, ...cleanBody } = clientRawRequest.body || {};
            cleanRawReq = { ...clientRawRequest, body: cleanBody };
          }
          return handleSingleModelChat(b, m, cleanRawReq, request, apiKey, modelStr);
        },
        log,
        comboName: modelStr,
        judgeModel: comboStrategies[modelStr]?.judgeModel,
        tuning: comboStrategies[modelStr]?.fusionTuning,
      });
    }

    const comboStickyLimit = settings.comboStickyRoundRobinLimit;
    log.info("CHAT", `the chain sails "${modelStr}" · ${augmentedModels.length} models · ${comboStrategy} · sticky ${comboStickyLimit}`);
    return handleComboChat({
      body,
      models: augmentedModels,
      handleSingleModel: withCapacityAdapterStripping(
        (b, m) => handleSingleModelChat(b, m, clientRawRequest, request, apiKey),
        adapterAdded
      ),
      log,
      comboName: modelStr,
      comboStrategy,
      comboStickyLimit,
      fallbackRulesRepo
    });
  }

  // Single model request — may still switch to a capacity-adapter model if the
  // target lacks a capability the request needs (e.g. no vision, request has an image).
  const soloAugmented = augmentModelsWithCapacityAdapter([modelStr], requiredCapabilities, settings);
  if (soloAugmented.length > 1) {
    const adapterAdded = soloAugmented.filter((m) => m !== modelStr);
    log.info("CHAT", `capacity adapter for [${[...requiredCapabilities].join(",")}] on "${modelStr}" → the chain widens: ${soloAugmented.join(", ")}`);
    return handleComboChat({
      body,
      models: soloAugmented,
      handleSingleModel: withCapacityAdapterStripping(
        (b, m) => handleSingleModelChat(b, m, clientRawRequest, request, apiKey),
        adapterAdded
      ),
      log,
      comboName: modelStr,
      comboStrategy: getActiveAdapterStrategy(requiredCapabilities, settings),
      fallbackRulesRepo
    });
  }

  return handleSingleModelChat(body, modelStr, clientRawRequest, request, apiKey);
}

/**
 * Handle single model chat request
 */
async function handleSingleModelChat(body, modelStr, clientRawRequest = null, request = null, apiKey = null, comboName = null) {
  const modelInfo = await getModelInfo(modelStr);

  // If provider is null, this might be a combo name - check and handle
  if (!modelInfo.provider) {
    const comboModels = await getComboModels(modelStr);
    if (comboModels) {
      const chatSettings = await getSettings();
      // Seam 2 — bound here because this nested-combo branch lives inside
      // handleSingleModelChat, a scope the outer binding in handleChat never
      // crosses: `fallbackRulesRepo` was a bare name on this path and every
      // request that reached it died with a ReferenceError. The binder memoizes
      // a successful bind, so re-binding per call costs nothing.
      const fallbackRulesRepo = await getFallbackRulesRepo();
      // Check for combo-specific strategy first, fallback to global
      const comboStrategies = chatSettings.comboStrategies || {};
      const comboSpecificStrategy = comboStrategies[modelStr]?.fallbackStrategy;
      const comboStrategy = comboSpecificStrategy || chatSettings.comboStrategy || "fallback";
      const requiredCapabilities = detectRequiredCapabilities(body);
      const augmentedModels = augmentModelsWithCapacityAdapter(comboModels, requiredCapabilities, chatSettings);
      const adapterAdded = augmentedModels.filter((m) => !comboModels.includes(m));

      if (comboStrategy === "fusion") {
        log.info("CHAT", `the panel convenes "${modelStr}" · ${comboModels.length} models · fusion`);
        return handleFusionChat({
          body,
          models: comboModels,
          handleSingleModel: (b, m, isPanel) => {
            let cleanRawReq = clientRawRequest;
            if (isPanel && clientRawRequest) {
              const { tools, tool_choice, ...cleanBody } = clientRawRequest.body || {};
              cleanRawReq = { ...clientRawRequest, body: cleanBody };
            }
            return handleSingleModelChat(b, m, cleanRawReq, request, apiKey, modelStr);
          },
          log,
          comboName: modelStr,
          judgeModel: comboStrategies[modelStr]?.judgeModel,
          tuning: comboStrategies[modelStr]?.fusionTuning,
        });
      }

      const comboStickyLimit = chatSettings.comboStickyRoundRobinLimit;
      log.info("CHAT", `the chain sails "${modelStr}" · ${augmentedModels.length} models · ${comboStrategy} · sticky ${comboStickyLimit}`);
      return handleComboChat({
        body,
        models: augmentedModels,
        handleSingleModel: withCapacityAdapterStripping(
          (b, m) => handleSingleModelChat(b, m, clientRawRequest, request, apiKey, modelStr),
          adapterAdded
        ),
        log,
        comboName: modelStr,
        comboStrategy,
        comboStickyLimit,
        fallbackRulesRepo
      });
    }
    log.warn("CHAT", "unreadable chart reference", { model: modelStr });
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid model format");
  }

  const { provider, model } = modelInfo;

  // Routing shown in the unified "▶" line (client model → provider/model)

  // Extract userAgent from request
  const userAgent = request?.headers?.get("user-agent") || "";

  // Try with available accounts (fallback on errors)
  const excludeConnectionIds = new Set();
  let lastError = null;
  let lastStatus = null;

  // Advisory pin (e.g. freebuff session affinity) — resolved once, fail-open.
  // Iteration >= 2 degrades cleanly: an excluded pin falls through to strategy.
  const preferredConnectionId = await resolveConnectionPreference(provider, model);

  while (true) {
    const credentials = await getProviderCredentials(provider, excludeConnectionIds, model, { preferredConnectionId });

    // All accounts unavailable
    if (!credentials || credentials.allRateLimited) {
      if (credentials?.allRateLimited) {
        const errorMsg = lastError || credentials.lastError || "Unavailable";
        // Always 503 when every credential is rate-limited: lastStatus may carry
        // a stale or provider-specific code that masks Service Unavailable, and
        // combo fallback + clients key their retry logic on 503 (ported from
        // upstream 9router 15687d19 — W1, v0.9.47).
        const status = HTTP_STATUS.SERVICE_UNAVAILABLE;
        log.warn("CHAT", `${provider}/${model} riding at anchor · ${errorMsg} (${credentials.retryAfterHuman})`);
        return unavailableResponse(status, `[${provider}/${model}] ${errorMsg}`, credentials.retryAfter, credentials.retryAfterHuman);
      }
      if (excludeConnectionIds.size === 0) {
        log.warn("AUTH", `every mooring for ${provider} is dark`);
        return errorResponse(HTTP_STATUS.NOT_FOUND, `No active credentials for provider: ${provider}`);
      }
      log.warn("CHAT", "the fleet is spent — no mooring left to try", { provider });
      return errorResponse(lastStatus || HTTP_STATUS.SERVICE_UNAVAILABLE, lastError || "All accounts unavailable");
    }

    // Account selection shown in the unified "▶" line (acc:...)
    const refreshedCredentials = await checkAndRefreshToken(provider, credentials);

    // Ensure real project ID is available for providers that need it (P0 fix: cold miss)
    if ((provider === "antigravity" || provider === "gemini-cli") && !refreshedCredentials.projectId) {
      const pid = await getProjectIdForConnection(credentials.connectionId, refreshedCredentials.accessToken, provider);
      if (pid) {
        refreshedCredentials.projectId = pid;
        // Persist to DB in background so subsequent requests have it immediately
        updateProviderCredentials(credentials.connectionId, { projectId: pid }).catch(() => { });
      }
    }

    // W6 · accountSemaphore — per `provider:account:proxy` FIFO concurrency gate.
    // Held across the whole `handleChatCore` call and released in the `finally`
    // below, so a slot is never leaked on a throw. The gate is bounded: when its
    // queue is full the acquire REJECTS (drop-and-log) rather than growing, and
    // the account is excluded so the loop falls through to the next one instead
    // of stalling. Bypass is explicit: `providerSpecificData.maxConcurrency` of
    // 0 or null, or `semaphoreEnabled: false` in settings.
    const chatSettings = await getSettings();
    const proxyBucketHash = deriveProxyBucketHash(credentials.providerSpecificData);
    const semaphoreKey = resolveAccountSemaphoreKey({
      provider,
      model,
      connectionId: credentials.connectionId,
      credentials: refreshedCredentials,
      proxyHash: proxyBucketHash,
    });
    const semaphoreMax = resolveAccountSemaphoreMaxConcurrency(refreshedCredentials);
    const semaphoreEnabled = chatSettings.semaphoreEnabled !== false && chatSettings.semaphoreEnabled !== 0;
    let semaphoreRelease = () => { };
    if (semaphoreEnabled && semaphoreKey && semaphoreMax != null) {
      try {
        semaphoreRelease = await acquireAccountSemaphore(semaphoreKey, {
          maxConcurrency: semaphoreMax,
          timeoutMs: 30_000,
          log: { warn: (msg) => log.warn("AUTH", msg) },
        });
      } catch (e) {
        if (isSemaphoreCapacityError(e)) {
          log.warn("AUTH", `${credentials.connectionName} at capacity (${e.reason}) — bearing for the next harbor`);
          excludeConnectionIds.add(credentials.connectionId);
          lastError = `Account at capacity (${e.reason})`;
          lastStatus = HTTP_STATUS.SERVICE_UNAVAILABLE;
          continue;
        }
        throw e;
      }
    }
    // Use shared chatCore
    const providerThinking = (chatSettings.providerThinking || {})[provider] || null;
    const upstreamStartedAt = Date.now();
    // W2a (§3.2.3) — the measured duration the fitness EWMA may learn from.
    // The SAME law the metrics call below states: handleChatCore returns as soon
    // as a stream opens, so for a streamed turn a delta taken here is TTFT, not
    // upstream duration. Handing it over as "latency" would poison the average
    // with a fiction the old NULL never told. Non-streaming turns carry the real
    // number; streaming turns stay honestly absent. Computed by the A1 helper so
    // the success signal and the error signal can never disagree.
    const outcomeLatency = () => (body.stream === true ? null : Date.now() - upstreamStartedAt);
    let result;
    try {
      result = await handleChatCore({
        body: { ...body, model: `${provider}/${model}` },
        modelInfo: { provider, model },
        credentials: refreshedCredentials,
        log,
        clientRawRequest,
        connectionId: credentials.connectionId,
        userAgent,
        apiKey,
        ccFilterNaming: !!chatSettings.ccFilterNaming,
        rtkEnabled: !!chatSettings.rtkEnabled,
        headroomEnabled: !!chatSettings.headroomEnabled,
        headroomUrl: chatSettings.headroomUrl || DEFAULT_HEADROOM_URL,
        headroomCompressUserMessages: !!chatSettings.headroomCompressUserMessages,
        headroomTimeoutMs: Number(chatSettings.headroomTimeoutMs) > 0 ? Number(chatSettings.headroomTimeoutMs) : undefined,
        cavemanEnabled: !!chatSettings.cavemanEnabled,
        cavemanLevel: chatSettings.cavemanLevel || "full",
        ponytailEnabled: !!chatSettings.ponytailEnabled,
        ponytailLevel: chatSettings.ponytailLevel || "full",
        adhdEnabled: !!chatSettings.adhdEnabled,
        adhdLevel: chatSettings.adhdLevel || "full",
        userInjectors: chatSettings.userInjectors || null,
        pxpipeEnabled: !!chatSettings.pxpipeEnabled,
        pxpipeMinChars: chatSettings.pxpipeMinChars,
        pxpipeTimeoutMs: chatSettings.pxpipeTimeoutMs,
        // Lazily warms the in-process module on first use; null when not installed (fail-open)
        pxpipeTransform: chatSettings.pxpipeEnabled ? await getPxpipeTransform() : null,
        onPxpipeEvent: appendPxpipeEvent,
        providerThinking,
        // Migration 015 — attribute this request's usage to the requesting combo
        // (slash-bearing name, v0.9.39). NULL for direct provider/model requests.
        combo: comboName || null,
        // Detect source format by endpoint + body
        sourceFormatOverride: request?.url ? detectFormatByEndpoint(new URL(request.url).pathname, body) : null,
        onCredentialsRefreshed: async (newCreds) => {
          await updateProviderCredentials(credentials.connectionId, {
            ...newCreds,
            existingProviderSpecificData: credentials.providerSpecificData,
            testStatus: "active"
          });
        },
        onRequestSuccess: async () => {
          // W2a (plan §3.2.3) — `upstreamStartedAt` is the one clock both the
          // success and failure signals share, so the fitness EWMA learns from
          // a real measured number instead of staying NULL on the success path.
          await clearAccountError(credentials.connectionId, credentials, model, Date.now(), outcomeLatency());
        }
      });
    } finally {
      // Always release the slot — a throw out of handleChatCore must not leak it.
      semaphoreRelease();
    }

    // Observability (F-8/F-9): one completed upstream attempt. Duration is
    // recorded only for non-streaming turns — handleChatCore returns as soon as
    // a stream opens, so timing it here would label TTFT as end-to-end.
    const attemptStatus = result.success ? 200 : (result.status || 502);
    const elapsedMs = Date.now() - upstreamStartedAt;
    metrics.recordRequest({
      provider, model, endpoint: "chat", status: attemptStatus,
      durationMs: body.stream === true ? 0 : elapsedMs,
    });
    recordSpan({
      provider, model, status: String(attemptStatus),
      durationMs: body.stream === true ? 0 : elapsedMs,
    });
    if (!result.success) metrics.recordUpstreamError({ provider, model, status: attemptStatus });

    // ERROR-THRESHOLD EVENT — one honest emission point, beside the metrics
    // counter and only on a REAL failed attempt (a success returned above;
    // a stage denial never reaches here). The burst counter is synchronous and
    // fail-open; the emission is fire-and-forget. The payload carries the
    // upstream error line, which the house masker scrubs before it leaves.
    if (!result.success) {
      const burst = noteUpstreamError({ provider, model, status: attemptStatus, error: result.error ?? null });
      if (burst) emitWebhook("error", burst);
    }

    if (result.success) return result.response;

    // Antigravity 409/429: refresh live quota to get exact resetAt before locking
    // (quota-aware routing — upstream 1a3db1ef + ac98dd9d, W5 v0.9.51)
    let quotaResetMs = null;
    let resetsAtMs = result.resetsAtMs;
    if (provider === "antigravity" && (result.status === 409 || result.status === 429)) {
      quotaResetMs = await handleAntigravityQuotaError(
        credentials.connectionId, result.status, model,
        refreshedCredentials.accessToken, credentials.providerSpecificData
      );
      if (quotaResetMs) resetsAtMs = quotaResetMs;
    }
    // zcode-plan: the cached billing balance names the model's own reset. A spent
    // entitlement routes away at once; the same instant flows on as resetsAtMs so
    // markAccountUnavailable still persists a modelLock the rotation can honour.
    // 402 (G2/G11) is the exhausted-plan answer too — it must consult the same
    // cached billingResetAtMs rather than settle for the generic 2-min rule.
    let zcodeQuotaResetMs = null;
    if (provider === "zcode-plan" && (result.status === 402 || result.status === 429 || result.status === 529 || result.status === 405 || result.status === 503)) {
      const quota = credentials?.providerSpecificData?.zcodeQuota || null;
      zcodeQuotaResetMs = quota ? quotaResetAtMs(quota, model) : null;
      if (zcodeQuotaResetMs && !resetsAtMs) resetsAtMs = zcodeQuotaResetMs;
    }
    // Exhausted Antigravity model is blocked only in RAM cache until upstream resetAt.
    // Do not persist a modelLock_* for this path.
    const shouldFallback = (provider === "antigravity" && quotaResetMs) || (provider === "zcode-plan" && zcodeQuotaResetMs)
      ? true
      : (await markAccountUnavailable(credentials.connectionId, result.status, result.error, provider, model, resetsAtMs, outcomeLatency())).shouldFallback;

    if (shouldFallback) {
      metrics.recordFallback({ provider, model, reason: result.status === 429 ? "rate_limited" : "upstream_error" });
      log.warn("FALLBACK", `${credentials.connectionName} unavailable (${result.status}) — bearing for the next harbor`);
      excludeConnectionIds.add(credentials.connectionId);
      lastError = result.error;
      lastStatus = result.status;
      continue;
    }

    return result.response;
  }
}
