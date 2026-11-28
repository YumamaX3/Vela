/**
 * Context Fit — the pure history-fitting kernel.
 *
 * One truth for "does this conversation fit the model's context window, and if
 * not, what is the smallest honest cut?" Deterministic and dependency-free:
 * no fs, no db, no network, no clock, no randomness.
 *
 * Callers hand it the request body — OpenAI `messages`, Responses-style `input`,
 * Gemini-style `contents`, or a bare message array — and it returns the SAME
 * shape, by identity when the history already fits.
 *
 * The four laws:
 *   1. Skip-trim-when-fits — a history under budget is returned untouched.
 *   2. Atomic tool groups — an assistant tool_calls message moves and dies
 *      together with every following tool result naming its call ids.
 *   3. Media-aware — image/audio payload chars count toward the estimate
 *      (payload length / 4 tokens, the same coarse char rule as text: it
 *      approximates base64 payloads, not the provider's vision tokenizer) and
 *      media-bearing messages are the last thing dropped.
 *   4. Bounded fit — trim oldest complete groups first, then tail groups, never
 *      the current user turn; the result fits the budget whenever the system
 *      instructions plus the current user turn alone fit it.
 */

const CHARS_PER_TOKEN = 4;
const DEFAULT_CONTEXT_WINDOW = 200000;
const FIT_RATIO = 0.8;
const SHAPE_KEYS = ["messages", "input", "contents"];

const MEDIA_TYPES = new Set([
  "image", "image_url", "input_image", "audio", "input_audio", "audio_url",
  "video", "input_video", "file", "media", "inline_data", "file_data",
]);

function resolveHistory(body) {
  if (Array.isArray(body)) return { arr: body, key: null };
  if (!body || typeof body !== "object") return null;
  for (const key of SHAPE_KEYS) {
    if (Array.isArray(body[key])) return { arr: body[key], key };
  }
  return null;
}

function partsOf(m) {
  if (Array.isArray(m?.parts)) return m.parts;
  if (Array.isArray(m?.content)) return m.content;
  return [];
}

function mediaPayload(part) {
  if (!part || typeof part !== "object") return null;
  const inline = part.inlineData ?? part.inline_data;
  const file = part.fileData ?? part.file_data;
  const candidates = [
    part.image_url?.url ?? part.image_url,
    part.audio_url?.url ?? part.audio_url,
    part.url,
    part.data,
    part.source?.data,
    part.input_audio?.data,
    part.file?.file_data,
    inline?.data,
    file?.fileUri ?? file?.file_uri,
    part.image?.url ?? part.image,
  ];
  for (const c of candidates) if (typeof c === "string") return c;
  return null;
}

function isMediaPart(part) {
  if (!part || typeof part !== "object") return false;
  if (MEDIA_TYPES.has(part.type)) return true;
  if (part.inlineData || part.inline_data || part.fileData || part.file_data) return true;
  return false;
}

function hasMedia(m) {
  if (partsOf(m).some(isMediaPart)) return true;
  if (typeof m?.content === "string" && /data:(?:image|audio|video)\//.test(m.content)) return true;
  if (Array.isArray(m?.images) && m.images.length > 0) return true;
  if (Array.isArray(m?.experimental_attachments) && m.experimental_attachments.length > 0) return true;
  return false;
}

function objectChars(value) {
  if (typeof value === "string") return value.length;
  if (!value || typeof value !== "object") return 0;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

function partChars(part) {
  if (typeof part === "string") return part.length;
  if (!part || typeof part !== "object") return 0;
  let n = 0;
  if (typeof part.text === "string") n += part.text.length;
  const payload = mediaPayload(part);
  if (payload) n += payload.length;
  n += objectChars(part.functionCall?.arguments);
  n += objectChars(part.functionResponse?.response);
  return n;
}

function messageChars(m) {
  if (!m || typeof m !== "object") return 0;
  let n = 0;
  const content = m.content ?? m.parts;
  if (typeof content === "string") n += content.length;
  else if (Array.isArray(content)) {
    for (const part of content) n += partChars(part);
  }
  if (Array.isArray(m.tool_calls)) {
    for (const call of m.tool_calls) n += objectChars(call?.function?.arguments);
  }
  if (Array.isArray(m.images)) {
    for (const img of m.images) n += objectChars(img);
  }
  if (Array.isArray(m.experimental_attachments)) {
    for (const a of m.experimental_attachments) n += objectChars(a?.url ?? a);
  }
  n += objectChars(m.arguments);
  n += objectChars(m.output);
  return n;
}

function bodyExtraChars(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return 0;
  let n = 0;
  if (typeof body.instructions === "string") n += body.instructions.length;
  const system = body.systemInstruction ?? body.system_instruction;
  if (typeof system === "string") n += system.length;
  else if (system && typeof system === "object") {
    n += messageChars({ parts: system.parts ?? system.content ?? system });
  }
  return n;
}

function charsOfMessages(msgs) {
  let total = 0;
  for (const m of msgs) total += messageChars(m);
  return total;
}

export function estimateHistoryCost(body) {
  const resolved = resolveHistory(body);
  if (!resolved) return 0;
  const chars = charsOfMessages(resolved.arr) + bodyExtraChars(body);
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

const isSystemRole = (m) => m?.role === "system" || m?.role === "developer";
const isAssistantMsg = (m) =>
  m?.role === "assistant" || m?.role === "model" ||
  m?.type === "function_call" || m?.type === "reasoning";
const isToolResultMsg = (m) =>
  m?.role === "tool" || m?.type === "function_call_output" ||
  partsOf(m).some((p) => p?.functionResponse);

function toolCallIds(m) {
  const ids = [];
  if (Array.isArray(m?.tool_calls)) {
    for (const call of m.tool_calls) {
      const id = call?.id ?? call?.call_id ?? call?.function?.id;
      if (typeof id === "string") ids.push(id);
    }
  }
  if (typeof m?.call_id === "string") ids.push(m.call_id);
  for (const p of partsOf(m)) {
    if (typeof p?.functionCall?.name === "string") ids.push(p.functionCall.name);
  }
  return ids;
}

function toolResultIds(m) {
  const ids = [];
  if (typeof m?.tool_call_id === "string") ids.push(m.tool_call_id);
  if (typeof m?.call_id === "string") ids.push(m.call_id);
  for (const p of partsOf(m)) {
    if (typeof p?.functionResponse?.name === "string") ids.push(p.functionResponse.name);
  }
  return ids;
}

function hasToolCalls(m) {
  if (Array.isArray(m?.tool_calls) && m.tool_calls.length > 0) return true;
  if (m?.type === "function_call") return true;
  return partsOf(m).some((p) => p?.functionCall);
}

function groupMessages(rest, mediaAware) {
  const groups = [];
  let i = 0;
  while (i < rest.length) {
    const first = rest[i];
    const msgs = [first];
    i += 1;
    if (hasToolCalls(first)) {
      const callIds = new Set(toolCallIds(first));
      while (i < rest.length && isToolResultMsg(rest[i])) {
        const ids = toolResultIds(rest[i]);
        if (ids.length > 0 && callIds.size > 0 && !ids.some((id) => callIds.has(id))) break;
        msgs.push(rest[i]);
        i += 1;
      }
    }
    const chars = charsOfMessages(msgs);
    const media = mediaAware && msgs.some(hasMedia);
    groups.push({ msgs, chars, media });
  }
  return groups;
}

// Drop oldest groups first; media-bearing groups survive the first pass.
function dropOldest(groups, total, budgetChars, protectLast) {
  for (let pass = 0; pass < 2 && total > budgetChars; pass += 1) {
    for (let i = 0; i < groups.length && total > budgetChars; ) {
      const group = groups[i];
      if (protectLast && i === groups.length - 1) {
        i += 1;
        continue;
      }
      if (pass === 0 && group.media) {
        i += 1;
        continue;
      }
      groups.splice(i, 1);
      total -= group.chars;
    }
  }
  return total;
}

export function fitHistory(body, options = {}) {
  const resolved = resolveHistory(body);
  if (!resolved || resolved.arr.length === 0) return body;
  const { arr, key } = resolved;

  const contextWindow = Number(options.contextWindow) > 0
    ? Number(options.contextWindow)
    : DEFAULT_CONTEXT_WINDOW;
  const maxOutput = Number(options.maxOutput) > 0 ? Number(options.maxOutput) : 0;
  const baseBudget = Math.floor(contextWindow * FIT_RATIO);
  const budgetTokens = maxOutput > 0 ? Math.max(1, baseBudget - maxOutput) : baseBudget;
  const budgetChars = budgetTokens * CHARS_PER_TOKEN;
  const mediaAware = options.mediaAware !== false;

  const system = arr.filter(isSystemRole);
  const rest = arr.filter((m) => !isSystemRole(m));
  const fullChars = charsOfMessages(arr) + bodyExtraChars(body);
  if (fullChars <= budgetChars) return body; // law 1: fits, untouched
  if (rest.length === 0) return body; // nothing but instructions: bounded floor

  const groups = groupMessages(rest, mediaAware);
  if (groups.length === 0) return body;

  let tailStart = groups.length - 1;
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (groups[i].msgs.some(isAssistantMsg)) {
      tailStart = i + 1;
      break;
    }
  }
  if (tailStart >= groups.length) tailStart = groups.length - 1;

  const older = groups.slice(0, tailStart);
  const tail = groups.slice(tailStart);

  let total = fullChars;
  total = dropOldest(older, total, budgetChars, false);
  total = dropOldest(tail, total, budgetChars, true);

  const kept = new Set(system);
  for (const group of older) for (const m of group.msgs) kept.add(m);
  for (const group of tail) for (const m of group.msgs) kept.add(m);

  const trimmed = arr.filter((m) => kept.has(m));
  if (trimmed.length === arr.length) return body;
  if (key === null) return trimmed;
  return { ...body, [key]: trimmed };
}
