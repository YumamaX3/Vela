// Gateway search interception kernel (Wave E4 helper, SRouter #2).
//
// Shape ported from SRouter: when a model emits a tool call naming a tool the
// client never declared, the gateway itself fulfils the call (here: web
// search) and feeds the result back, instead of surfacing an undefined-tool
// error to the client. The kernel is pure: it inspects a buffered,
// fully-assembled response body and decides. Buffering until first turn end
// is the expensive half of this lane, which is why production wiring stays
// behind VELA_SEARCH_INTERCEPT (default off) and lives in chatCore, a fenced
// file in this wave. See the wave report for the exact wiring seam.

export const SEARCH_INTERCEPT_ENV = "VELA_SEARCH_INTERCEPT";

const SEARCH_TOOL_NAMES = new Set([
  "web_search",
  "web-search",
  "search",
  "google_search",
  "google-search",
  "brave_search",
  "tavily_search",
  "exa_search",
]);

export function searchInterceptEnabled(env = process.env) {
  const v = String(env?.[SEARCH_INTERCEPT_ENV] || "").trim().toLowerCase();
  return v === "on" || v === "1" || v === "true";
}

function declaredToolNames(body) {
  const names = new Set();
  for (const t of Array.isArray(body?.tools) ? body.tools : []) {
    const name = t?.function?.name || t?.name;
    if (typeof name === "string" && name) names.add(name);
  }
  return names;
}

function toolCallsOf(body) {
  const calls = [];
  const choices = Array.isArray(body?.choices) ? body.choices : [];
  for (const choice of choices) {
    const msgCalls = choice?.message?.tool_calls;
    if (Array.isArray(msgCalls)) {
      for (const c of msgCalls) {
        calls.push({ name: c?.function?.name || c?.name || "", args: c?.function?.arguments ?? c?.args ?? c?.arguments });
      }
    }
    const content = choice?.message?.content;
    if (Array.isArray(content)) {
      for (const part of content) {
        if (part?.type === "tool_use" || part?.type === "function_call") {
          calls.push({ name: part?.name || "", args: part?.input ?? part?.arguments });
        }
      }
    }
  }
  return calls;
}

function queryOf(args) {
  if (typeof args === "string") {
    try { return queryOf(JSON.parse(args)); } catch { return args.trim(); }
  }
  if (args && typeof args === "object") {
    const q = args.query ?? args.q ?? args.search_query ?? "";
    return typeof q === "string" ? q.trim() : "";
  }
  return "";
}

/**
 * Decide whether a buffered response body carries an undefined search tool
 * call the gateway should fulfil.
 * @returns {{intercept:boolean, query:string, toolName:string|null}}
 */
export function detectUndefinedSearchCall(requestBody, responseBody) {
  const declared = declaredToolNames(requestBody || {});
  for (const call of toolCallsOf(responseBody || {})) {
    if (!call.name || declared.has(call.name)) continue;
    if (!SEARCH_TOOL_NAMES.has(call.name.toLowerCase())) continue;
    const query = queryOf(call.args);
    if (!query) continue;
    return { intercept: true, query, toolName: call.name };
  }
  return { intercept: false, query: "", toolName: null };
}
