import { FORMATS } from "../../transformer/translator/formats.js";
import { needsTranslation } from "../../transformer/translator/index.js";
import { createSSETransformStreamWithLogger, createPassthroughStreamWithLogger } from "../../utils/stream.js";
import { pipeWithDisconnect } from "../../utils/streamHandler.js";
import { PROVIDERS } from "../../config/providers.js";
import { HTTP_STATUS, STREAM_STALL_TIMEOUT_MS } from "../../config/runtimeConfig.js";
import { buildAbortedResponsesTerminalBytes } from "../../utils/responsesStreamHelpers.js";
import { buildStreamErrorBytes } from "../../utils/streamHelpers.js";
import { buildCoercedSSEResponse } from "./coercedSseHandler.js";
import { normalizeKimiToolCalls } from "../../utils/kimiToolParser.js";
import { buildRequestDetail, extractRequestConfig, saveUsageStats, formatDoneLine } from "./requestDetail.js";
import { saveRequestDetail } from "@/lib/usageDb.js";
import { guardOutboundStream, scanOutboundPayload, auditDecision, BLOCK_STATUS, BLOCKED_OUTBOUND } from "@/lib/guardrails/pipeline.js";
import { createErrorResult } from "../../utils/error.js";
import { SSE_HEADERS_CORS as SSE_HEADERS } from "../../utils/sseConstants.js";
import * as keeperLog from "../../../src/sse/utils/logger.js";

// Codex returns Responses API SSE → which client format to translate INTO, by request sourceFormat.
// Gemini-family all map to ANTIGRAVITY decoder; unknown sources fall back to OPENAI.
const CODEX_SOURCE_TO_TARGET = {
  [FORMATS.OPENAI_RESPONSES]: FORMATS.OPENAI_RESPONSES,
  [FORMATS.CLAUDE]: FORMATS.CLAUDE,
  [FORMATS.ANTIGRAVITY]: FORMATS.ANTIGRAVITY,
  [FORMATS.GEMINI]: FORMATS.ANTIGRAVITY,
  [FORMATS.GEMINI_CLI]: FORMATS.ANTIGRAVITY,
};
// How long to hold a stream while waiting for the first real output. Past this
// the stream is released unconditionally: a slow reasoning model must not be
// mistaken for a dead one, and holding bytes forever would starve clients.
const EMPTY_STREAM_GATE_MAX_MS = Number(process.env.EMPTY_STREAM_GATE_MAX_MS) > 0
  ? Number(process.env.EMPTY_STREAM_GATE_MAX_MS)
  : 120 * 1000;

const GATE_DEADLINE = Symbol("gate-deadline");

// Hold a stream until it proves it will answer. An upstream can accept a
// request with HTTP 200, emit the SSE preamble, then close without a token.
// Nothing has reached the client yet in that window, so the attempt can fail
// and another account can be tried. A deadline release instead delivers,
// because a slow model is not a dead one.
async function gateOnFirstProductiveOutput(readable, isProductive, maxWaitMs) {
  const reader = readable.getReader();
  const buffered = [];
  let pendingRead = null;
  let timer = null;
  let upstreamEnded = false;
  let hitDeadline = false;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => resolve(GATE_DEADLINE), maxWaitMs);
  });
  try {
    while (!isProductive()) {
      pendingRead = pendingRead || reader.read();
      const winner = await Promise.race([pendingRead, deadline]);
      if (winner === GATE_DEADLINE) { hitDeadline = true; break; }
      pendingRead = null;
      if (winner.done) { upstreamEnded = true; break; }
      if (winner.value) buffered.push(winner.value);
    }
  } catch {
    pendingRead = null;
    upstreamEnded = true;
  } finally {
    clearTimeout(timer);
  }
  if (upstreamEnded && !isProductive()) {
    Promise.resolve(reader.cancel()).catch(() => { });
    return { deliver: false, reason: "empty-eof", body: null };
  }
  const carried = pendingRead;
  pendingRead = null;
  const body = new ReadableStream({
    async start(controller) {
      try {
        for (const chunk of buffered) controller.enqueue(chunk);
        if (carried) {
          const first = await carried;
          if (first.done) { controller.close(); return; }
          if (first.value) controller.enqueue(first.value);
        }
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) controller.enqueue(value);
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) { reader.cancel(reason).catch(() => {}); }
  });
  return { deliver: true, reason: hitDeadline ? "deadline" : "productive", body };
}

/**
 * Determine which SSE transform stream to use based on provider/format.
 */
function buildTransformStream({ provider, sourceFormat, targetFormat, userAgent, reqLogger, toolNameMap, customToolNames, model, connectionId, body, onStreamComplete, apiKey, onFirstProductive }) {
  const isDroidCLI = userAgent?.toLowerCase().includes("droid") || userAgent?.toLowerCase().includes("codex-cli");
  // Responses-API providers (e.g. codex) emit Responses SSE → translate into client format
  const isResponsesProvider = PROVIDERS[provider]?.format === FORMATS.OPENAI_RESPONSES;
  const needsCodexTranslation = isResponsesProvider && targetFormat === FORMATS.OPENAI_RESPONSES && !isDroidCLI;

  if (needsCodexTranslation) {
    const codexTarget = CODEX_SOURCE_TO_TARGET[sourceFormat] || FORMATS.OPENAI;
    return createSSETransformStreamWithLogger(FORMATS.OPENAI_RESPONSES, codexTarget, provider, reqLogger, toolNameMap, model, connectionId, body, onStreamComplete, apiKey, customToolNames, onFirstProductive);
  }

  if (needsTranslation(targetFormat, sourceFormat)) {
    return createSSETransformStreamWithLogger(targetFormat, sourceFormat, provider, reqLogger, toolNameMap, model, connectionId, body, onStreamComplete, apiKey, customToolNames, onFirstProductive);
  }

  return createPassthroughStreamWithLogger(provider, reqLogger, model, connectionId, body, onStreamComplete, apiKey, toolNameMap, onFirstProductive);
}

/**
 * Handle streaming response — pipe provider SSE through transform stream to client.
 */
export async function handleStreamingResponse({ providerResponse, provider, model, sourceFormat, targetFormat, userAgent, body, stream, translatedBody, finalBody, requestStartTime, connectionId, apiKey, clientRawRequest, onRequestSuccess, reqLogger, toolNameMap, customToolNames, streamController, onStreamComplete, streamDetailId, pxpipe, reqTag, log, combo, guardrail, poolId = null, attempt = null }) {
  // With a shared attempt, onRequestSuccess waits for the gate below: an
  // upstream that ends without output must not clear the account error state.
  // Without one, keep the immediate call this handler always made.
  const fireRequestSuccess = () => {
    if (!onRequestSuccess) return;
    Promise.resolve()
      .then(onRequestSuccess)
      .catch(err => {
        keeperLog.error("STREAM", "onRequestSuccess failed:", err?.message || err);
      });
  };
  if (!attempt) fireRequestSuccess();

  // When upstream returns HTML/text instead of SSE (e.g. Cloudflare 5xx error
  // page), piping it through the SSE transform stream causes Next.js
  // "failed to pipe response" and crashes the chat router. Read the body,
  // pull a short human-readable message from the <title>, sanitize it, and
  // return a clean JSON error instead. The message is stripped of HTML tags
  // and clamped so untrusted upstream text never reaches the client verbatim
  // (the UI may render error.message as HTML).
  const upstreamContentType = (providerResponse.headers.get('content-type') || '').toLowerCase();
  if (upstreamContentType && !upstreamContentType.includes('text/event-stream') && !upstreamContentType.includes('application/json')) {
    const bodyText = await providerResponse.text().catch(() => '');
    const titleMatch = bodyText.match(/<title>([^<]+)<\/title>/i);
    const sanitizedTitle = (titleMatch?.[1] || '').replace(/<[^>]*>/g, '').replace(/[\r\n]+/g, ' ').trim().slice(0, 160);
    const shortMsg = sanitizedTitle
      || (bodyText.length < 200 ? bodyText.replace(/<[^>]*>/g, '').trim().slice(0, 160) : `Upstream returned non-SSE response (${upstreamContentType})`);
    const status = providerResponse.status || 502;
    if (log?.errorLine) log.errorLine(reqTag, "✗", `BLOCKED ${status} · ${provider}/${model} · non-SSE (${upstreamContentType})\n    ${shortMsg}`);
    else keeperLog.warn("STREAM", `[STREAM] ${provider} | ${model} | blocked pipe: ${shortMsg} [${status}]`);
    streamController?.handleError?.(new Error(`upstream non-SSE: ${status}`));
    return {
      success: false,
      response: new Response(JSON.stringify({ error: { message: `[${status}]: ${shortMsg}` } }), {
        status,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      }),
    };
  }

  // W4 · Recovery (sibling-harbor-ports §3.1 — coercedSseHandler): the client
  // asked for SSE but the upstream answered with a single `application/json`
  // chat.completion body (the upstream was coerced to stream:false, e.g.
  // NVIDIA NIM-hosted Kimi-k2.6/k2.7). A JSON body cannot be piped through the
  // SSE transform — synthesize a well-formed SSE sequence from it instead so
  // the client still receives `data:` chunks ending in `[DONE]`.
  if (upstreamContentType.includes('application/json')) {
    let jsonBody;
    try {
      jsonBody = await providerResponse.clone().json();
    } catch {
      jsonBody = null;
    }
    if (jsonBody) {
      // Kimi-family models can leak native `functions.NAME:ID {json}` markup into
      // `content` instead of structured `tool_calls` — normalize it before the
      // synthetic stream is built (mirrors the non-streaming path).
      if (/kimi-k2\./i.test(model || "") && Array.isArray(jsonBody.choices)) {
        for (const choice of jsonBody.choices) {
          const msg = choice?.message;
          if (!msg || msg.role !== "assistant") continue;
          const { message: normalized, hasTools } = normalizeKimiToolCalls(msg);
          if (hasTools) choice.message = normalized;
        }
      }

      // GUARDRAILS — this upstream answered JSON to a streaming request, so
      // there is no stream to tap: the body is buffered and judged whole,
      // exactly like the buffered half of the non-streaming path.
      if (guardrail) {
        try {
          const decision = scanOutboundPayload(guardrail, jsonBody);
          if (decision.findings.length) {
            auditDecision({ guardrail, decision, direction: "outbound", provider, model, connectionId });
          }
          if (decision.action === "block") {
            streamController?.handleComplete?.();
            if (log?.errorLine) log.errorLine(reqTag, "🛡", `guardrail blocked response · ${provider}/${model} · ${decision.findings.length} finding(s)`);
            return createErrorResult(BLOCK_STATUS, BLOCKED_OUTBOUND);
          }
          if (decision.mutated) jsonBody = decision.value;
        } catch { /* fail-open */ }
      }

      streamController?.handleComplete?.();
      return { success: true, response: buildCoercedSSEResponse(jsonBody) };
    }
  }

  const transformStream = buildTransformStream({ provider, sourceFormat, targetFormat, userAgent, reqLogger, toolNameMap, customToolNames, model, connectionId, body, onStreamComplete, apiKey, onFirstProductive: attempt ? () => { attempt.productive = true; } : null });

  // Terminal bytes when the stream aborts after HTTP 200 was already sent, so the
  // client sees a real error instead of a silently truncated stream.
  // Responses passthrough keeps its own response.failed shape; every other client
  // format gets the OpenAI error frame + [DONE], or `event: error` for Claude.
  const isResponsesPassthrough = sourceFormat === FORMATS.OPENAI_RESPONSES && targetFormat === FORMATS.OPENAI_RESPONSES;
  const onAbortTerminal = isResponsesPassthrough
    ? buildAbortedResponsesTerminalBytes
    : (message) => buildStreamErrorBytes(HTTP_STATUS.GATEWAY_TIMEOUT, message, sourceFormat);
  const stallTimeoutMs = PROVIDERS[provider]?.stallTimeoutMs || STREAM_STALL_TIMEOUT_MS;
  const transformedBody = pipeWithDisconnect(providerResponse, transformStream, streamController, onAbortTerminal, stallTimeoutMs);

  // GUARDRAILS — OUTBOUND (streamed). The tap sits after translation, on the
  // bytes the client will actually read. It holds a 512-char window so a value
  // split across two deltas is caught as one value, masks only the text nodes,
  // and ends a blocked turn with the client format's own terminal frames.
  const guardedBody = guardrail
    ? guardOutboundStream(transformedBody, {
        guardrail,
        format: targetFormat,
        provider,
        model,
        connectionId,
        onBlock: ({ count }) => {
          if (log?.errorLine) log.errorLine(reqTag, "🛡", `guardrail blocked stream · ${provider}/${model} · ${count} finding(s)`);
        },
      })
    : transformedBody;

  saveRequestDetail(buildRequestDetail({
    provider, model, connectionId, combo,
    latency: { ttft: 0, total: Date.now() - requestStartTime },
    tokens: { prompt_tokens: 0, completion_tokens: 0 },
    request: extractRequestConfig(body, stream),
    providerRequest: finalBody || translatedBody || null,
    providerResponse: "[Streaming - raw response not captured]",
    response: { content: "[Streaming in progress...]", thinking: null, type: "streaming" },
    pxpipe,
    status: "success"
  }, { id: streamDetailId })).catch(err => {
    keeperLog.error("STREAM", "Failed to save streaming request:", err.message);
  });

  // Without a shared attempt there is no productivity signal, so the gate
  // could only ever conclude empty. Fall back to the ungated behaviour.
  if (!attempt) {
    return {
      success: true,
      response: new Response(guardedBody, { headers: SSE_HEADERS })
    };
  }

  const gate = await gateOnFirstProductiveOutput(guardedBody, () => !!attempt.productive, EMPTY_STREAM_GATE_MAX_MS);

  if (gate.reason === "deadline") {
    keeperLog.warn("STREAM", `[${provider}/${model}] no output after ${EMPTY_STREAM_GATE_MAX_MS}ms, releasing the stream and committing to this account`);
  }

  if (!gate.deliver) {
    // Nothing has reached the client, so this attempt can still rotate.
    // 502 matches no fatal rule, so the credential is not deactivated for it.
    const elapsed = Date.now() - requestStartTime;
    const message = `[${provider}/${model}] upstream ended the stream after ${elapsed}ms without producing any output`;
    keeperLog.warn("STREAM", `${message}, discarding this attempt and trying another account`);
    streamController?.handleComplete?.();
    return createErrorResult(502, message);
  }

  fireRequestSuccess();

  return {
    success: true,
    response: new Response(gate.body, { headers: SSE_HEADERS })
  };
}

/**
 * Build onStreamComplete callback for streaming usage tracking.
 */
export function buildOnStreamComplete({ provider, model, connectionId, apiKey, requestStartTime, body, stream, finalBody, translatedBody, clientRawRequest, pxpipe, rtk, httpStatus, reqTag, log, combo, poolId = null }) {
  const streamDetailId = `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

  // Shared with handleStreamingResponse: the transform sets productive the
  // first time the upstream emits real output, and both the rotation gate and
  // the recorded status read it. A tool-call-only turn counts as productive.
  const attempt = { productive: false };

  const onStreamComplete = (contentObj, usage, ttftAt) => {
    const latency = {
      ttft: ttftAt ? ttftAt - requestStartTime : Date.now() - requestStartTime,
      total: Date.now() - requestStartTime
    };
    const safeContent = contentObj?.content || "[Empty streaming response]";
    const safeThinking = contentObj?.thinking || null;

    // A stream that never produced output is a failed attempt, not a success.
    const status = attempt.productive ? "success" : "error";

    saveRequestDetail(buildRequestDetail({
      provider, model, connectionId, combo,
      latency,
      tokens: usage || { prompt_tokens: 0, completion_tokens: 0 },
      request: extractRequestConfig(body, stream),
      providerRequest: finalBody || translatedBody || null,
      providerResponse: safeContent,
      response: { content: safeContent, thinking: safeThinking, type: "streaming" },
      pxpipe,
      status
    }, { id: streamDetailId })).catch(err => {
      keeperLog.error("STREAM", "Failed to update streaming content:", err.message);
    });

    // Usage is recorded only for a productive attempt. An empty stream has no
    // completion to bill, and recording it as success hid these turns.
    if (attempt.productive) {
      saveUsageStats({ provider, model, tokens: usage, connectionId, apiKey, endpoint: clientRawRequest?.endpoint, combo, label: "STREAM USAGE", silent: true, latencyMs: latency.total, ttftMs: latency.ttft, httpStatus, rtk, poolId });
    }
    if (log?.line) log.line(reqTag, "📊", formatDoneLine({ usage, latency }));
  };

  return { onStreamComplete, streamDetailId, attempt };
}

// Test surface for the gate. Not used at runtime.
export const __test__ = {
  gateOnFirstProductiveOutput,
  EMPTY_STREAM_GATE_MAX_MS,
};
