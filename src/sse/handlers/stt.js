import {
  extractApiKey,
  getProviderCredentials, markAccountUnavailable,
} from "../services/auth.js";
import { authorizeApiRequest, withKeySlot } from "../services/keyGate.js";
import { getSettings } from "@/lib/localDb";
import { getModelInfo } from "../services/model.js";
import { handleSttCore } from "open-sse/handlers/sttCore.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { AI_PROVIDERS } from "@/shared/constants/providers";
import * as log from "../utils/logger.js";

// Providers requiring credentials for STT
const CREDENTIALED_PROVIDERS = new Set(
  Object.entries(AI_PROVIDERS)
    .filter(([, p]) => p.serviceKinds?.includes("stt") && !p.noAuth && p.sttConfig?.authType !== "none")
    .map(([id]) => id)
);

export async function handleStt(request) {
  // Migration 025 — the gate's in-flight slot is held until this request's
  // response settles; the body (and its inline gate) lives in handleSttBody.
  const ctx = {};
  const gate = await gateStt(request, ctx);
  if (!gate.ok) return gate.response;
  return withKeySlot(gate, () => handleSttBody(request, ctx));
}

/** The gate half of handleStt — resolves the key, returns its verdict. */
async function gateStt(request, ctx) {
  let formData;
  try {
    formData = await request.formData();
  } catch {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid multipart form data");
  }
  const modelStr = formData.get("model");
  const settings = await getSettings();
  const gate = await authorizeApiRequest(request, { requestModel: modelStr, settings, kind: "stt" });
  if (!gate.ok) return gate;
  Object.assign(ctx, { formData, modelStr, settings });
  return gate;
}

async function handleSttBody(request, ctx) {
  const { formData, modelStr, settings } = ctx;
  log.request("POST", `/v1/audio/transcriptions | ${modelStr}`);


  if (!modelStr) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing model");
  if (!formData.get("file")) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing required field: file");

  const modelInfo = await getModelInfo(modelStr);
  if (!modelInfo.provider) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid model format");

  const { provider, model } = modelInfo;
  log.info("ROUTING", `${provider}/${model}`);
  // A model row may declare its own transport (for example gemini-live); the
  // provider sttConfig format follows the row when it does.
  const modelRow = (AI_PROVIDERS[provider]?.models || []).find((m) => m.id === model);
  const sttConfig = modelRow?.transport === "gemini-live"
    ? { ...(AI_PROVIDERS[provider]?.sttConfig || {}), format: "gemini-live" }
    : AI_PROVIDERS[provider]?.sttConfig;

  // noAuth providers
  if (!CREDENTIALED_PROVIDERS.has(provider)) {
    const result = await handleSttCore({ provider, model, formData, sttConfig });
    if (result.success) return result.response;
    return errorResponse(result.status || HTTP_STATUS.BAD_GATEWAY, result.error || "STT failed");
  }

  // Credentialed — fallback loop
  const excludeConnectionIds = new Set();
  let lastError = null;
  let lastStatus = null;

  while (true) {
    const credentials = await getProviderCredentials(provider, excludeConnectionIds, model);

    if (!credentials || credentials.allRateLimited) {
      if (credentials?.allRateLimited) {
        const msg = lastError || credentials.lastError || "Unavailable";
        const status = lastStatus || Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE;
        return unavailableResponse(status, `[${provider}/${model}] ${msg}`, credentials.retryAfter, credentials.retryAfterHuman);
      }
      if (excludeConnectionIds.size === 0) return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${provider}`);
      return errorResponse(lastStatus || HTTP_STATUS.SERVICE_UNAVAILABLE, lastError || "All accounts unavailable");
    }

    log.info("AUTH", `\x1b[32mmoored at ${credentials.connectionName} (${provider})\x1b[0m`);

    const result = await handleSttCore({ provider, model, formData, credentials, sttConfig });

    if (result.success) return result.response;

    const { shouldFallback } = await markAccountUnavailable(credentials.connectionId, result.status, result.error, provider, model);
    if (shouldFallback) {
      excludeConnectionIds.add(credentials.connectionId);
      lastError = result.error;
      lastStatus = result.status;
      continue;
    }
    return result.response || errorResponse(result.status, result.error);
  }
}