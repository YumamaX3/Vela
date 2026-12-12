import { FORMATS } from "../transformer/translator/formats.js";
import { fallbackToolCallId } from "../transformer/translator/concerns/toolCall.js";
import { buildErrorBody } from "./error.js";
import { SSE_DONE } from "./sseConstants.js";
import * as log from "../../src/sse/utils/logger.js";

const sharedEncoder = new TextEncoder();

// Parse SSE data line
export function parseSSELine(line, format = null) {
  if (!line) return null;

  // NDJSON: a line that opens with "{" is raw JSON — recognized whether or not
  // the caller declared the format, because several callers pass none and a
  // bare object is unambiguous. The SSE path below is untouched ("data: ..."
  // never begins with "{").
  if (format === FORMATS.OLLAMA || line.trimStart().startsWith("{")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      return JSON.parse(trimmed);
    } catch (error) {
      return null;
    }
  }

  // Standard SSE format: "data: {...}"
  if (line.charCodeAt(0) !== 100) return null; // 'd' = 100

  const data = line.slice(5).trim();
  if (data === "[DONE]") return { done: true };

  try {
    return JSON.parse(data);
  } catch (error) {
    if (data.length > 0 && data.length < 1000) {
      log.info("STREAM", `[WARN] Failed to parse SSE line (${data.length} chars): ${data.substring(0, 100)}...`);
    }
    return null;
  }
}

// Check if chunk has valuable content (not empty)
export function hasValuableContent(chunk, format) {
  // OpenAI format
  if (format === FORMATS.OPENAI && chunk.choices?.[0]?.delta) {
    const delta = chunk.choices[0].delta;
    return delta.content && delta.content !== "" ||
           delta.reasoning_content && delta.reasoning_content !== "" ||
           delta.tool_calls && delta.tool_calls.length > 0 ||
           chunk.choices[0].finish_reason ||
           delta.role;
  }

  // Claude format
  if (format === FORMATS.CLAUDE) {
    const isContentBlockDelta = chunk.type === "content_block_delta";
    const hasText = chunk.delta?.text && chunk.delta.text !== "";
    const hasThinking = chunk.delta?.thinking && chunk.delta.thinking !== "";
    const hasInputJson = chunk.delta?.partial_json && chunk.delta.partial_json !== "";
    
    if (isContentBlockDelta && !hasText && !hasThinking && !hasInputJson) {
      return false;
    }
    return true;
  }

  return true; // Other formats: keep all chunks
}

// Whether a parsed upstream event carries real output. Framing alone
// (message_start, role-only deltas, pings) is not output, but reasoning and
// thinking deltas are: a reasoning model emits them for a long stretch before
// any answer text, and treating them as silence would strand that stream.
export function carriesProductiveOutput(chunk) {
  if (!chunk || typeof chunk !== "object") return false;
  const delta = chunk.choices?.[0]?.delta;
  if (delta) {
    if (typeof delta.content === "string" && delta.content !== "") return true;
    if (typeof delta.reasoning_content === "string" && delta.reasoning_content !== "") return true;
    if (typeof delta.reasoning === "string" && delta.reasoning !== "") return true;
    if (typeof delta.refusal === "string" && delta.refusal !== "") return true;
    if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) return true;
  }
  if (typeof chunk.delta?.text === "string" && chunk.delta.text !== "") return true;
  if (typeof chunk.delta?.thinking === "string" && chunk.delta.thinking !== "") return true;
  if (typeof chunk.delta?.partial_json === "string" && chunk.delta.partial_json !== "") return true;
  if (chunk.type === "content_block_start" && chunk.content_block?.type === "tool_use") return true;
  const parts = chunk.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    for (const part of parts) {
      if (typeof part?.text === "string" && part.text !== "") return true;
      if (part?.functionCall) return true;
    }
  }
  if (typeof chunk.type === "string" && chunk.type.startsWith("response.")) {
    if (chunk.type.endsWith(".delta") || chunk.type.endsWith(".done")) return true;
  }
  if (typeof chunk.message?.content === "string" && chunk.message.content !== "") return true;
  const completion = chunk.usage?.completion_tokens ?? chunk.usage?.output_tokens ?? chunk.usageMetadata?.candidatesTokenCount;
  if (typeof completion === "number" && completion > 0) return true;
  return false;
}

// Ensure every streamed tool_call carries an id.
//
// OpenAI's streaming contract: the id and function.name arrive on the FIRST
// fragment of a tool call; later fragments carry only `index` + argument
// deltas. Some providers instead open a brand-new `index` in a late fragment
// and omit the id entirely. Strict OpenAI-compatible clients
// (@ai-sdk/openai-compatible) then throw
// "AI_InvalidResponseDataError: Expected 'id' to be a string." and abort the
// whole turn.
//
// Fix: remember the id per tool-call index, and mint one when a fragment
// opens an index the client has not seen yet. The id must be stable for the
// rest of the call, so a later fragment with the same index reuses it.
//
// Returns true when a chunk was modified.
export function ensureStreamToolCallIds(chunk, seenIds) {
  if (!chunk?.choices?.length) return false;
  let changed = false;

  for (const choice of chunk.choices) {
    const calls = choice?.delta?.tool_calls;
    if (!Array.isArray(calls)) continue;

    for (const tc of calls) {
      if (!tc || typeof tc !== "object") continue;

      if (typeof tc.id === "string" && tc.id.length > 0) {
        if (tc.index !== undefined) seenIds.set(tc.index, tc.id);
        continue;
      }

      // No id on this fragment. Reuse the one already seen for this index, or
      // mint one when the index is new to the client.
      const known = tc.index !== undefined ? seenIds.get(tc.index) : undefined;
      const id = known || fallbackToolCallId(tc.index);
      tc.id = id;
      if (tc.index !== undefined) seenIds.set(tc.index, id);
      changed = true;
    }
  }

  return changed;
}

// Restore original tool names on an OpenAI-shaped streamed chunk.
//
// A fingerprint/cloaking pass renames a colliding caller tool on the wire
// (read → read_client, or a suffixed name). On the translate path the
// decloak runs inside translateResponse(); on the PASSTHROUGH path nothing
// did, so the client received a call to a tool it never declared and answered
// "Model tried to call unavailable tool 'read_client'". The request-side map
// is handed to the stream for exactly this.
//
// Returns true when a name was restored.
export function restoreStreamToolNames(chunk, toolNameMap) {
  if (!toolNameMap?.size || !chunk?.choices?.length) return false;
  let changed = false;

  for (const choice of chunk.choices) {
    const calls = choice?.delta?.tool_calls;
    if (!Array.isArray(calls)) continue;
    for (const tc of calls) {
      const fn = tc?.function;
      if (!fn || typeof fn.name !== "string") continue;
      const original = toolNameMap.get(fn.name);
      if (original && original !== fn.name) {
        fn.name = original;
        changed = true;
      }
    }
  }

  return changed;
}

// Fix invalid id (generic or too short)
export function fixInvalidId(parsed) {
  if (parsed.id && (parsed.id === "chat" || parsed.id === "completion" || parsed.id.length < 8)) {
    const fallbackId = parsed.extend_fields?.requestId || 
                      parsed.extend_fields?.traceId || 
                      Date.now().toString(36);
    parsed.id = `chatcmpl-${fallbackId}`;
    return true;
  }
  return false;
}

function cleanUsagePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload;
  }

  let cleaned = payload;

  if ("usage" in cleaned) {
    if (cleaned.usage === null) {
      const { usage, ...payloadWithoutUsage } = cleaned;
      cleaned = payloadWithoutUsage;
    } else if (typeof cleaned.usage === "object" && cleaned.usage.perf_metrics === null) {
      const { perf_metrics, ...usageWithoutPerf } = cleaned.usage;
      cleaned = { ...cleaned, usage: usageWithoutPerf };
    }
  }

  if (cleaned.response && typeof cleaned.response === "object" && !Array.isArray(cleaned.response)) {
    const cleanedResponse = cleanUsagePayload(cleaned.response);
    if (cleanedResponse !== cleaned.response) {
      cleaned = { ...cleaned, response: cleanedResponse };
    }
  }

  return cleaned;
}

// Format output as SSE
export function formatSSE(data, sourceFormat) {
  if (data === null || data === undefined) return "data: null\n\n";
  if (data && data.done) return "data: [DONE]\n\n";

  // OpenAI Responses API format
  if (data && data.event && data.data) {
    const cleanedEventData = cleanUsagePayload(data.data);
    return `event: ${data.event}\ndata: ${JSON.stringify(cleanedEventData)}\n\n`;
  }

  data = cleanUsagePayload(data);

  // Claude format
  if (sourceFormat === FORMATS.CLAUDE && data && data.type) {
    return `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
  }

  return `data: ${JSON.stringify(data)}\n\n`;
}

// Terminal frames for a stream that aborted after HTTP 200 was already sent, so
// the status code can no longer change. OpenAI-compatible clients (openai-python
// raises APIError on any `data:` payload carrying an `error` key, checked before
// [DONE]) need the error frame first, then [DONE]; Anthropic clients need
// `event: error`. Never fabricate a successful finish_reason instead.
//
// Returns encoded bytes: onAbortTerminal callbacks are enqueued verbatim, same
// as buildAbortedResponsesTerminalBytes.
//
// NOTE: non-SSE client formats (Ollama NDJSON) get an SSE frame here — dead in
// practice because detectFormatByEndpoint never resolves to OLLAMA.
export function buildStreamErrorBytes(statusCode, message, clientFormat) {
  const { error } = buildErrorBody(statusCode, message);

  const sse = clientFormat === FORMATS.CLAUDE
    ? formatSSE({ type: "error", error }, FORMATS.CLAUDE)
    : formatSSE({ error }, clientFormat) + SSE_DONE;

  return sharedEncoder.encode(sse);
}
