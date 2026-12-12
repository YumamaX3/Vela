// Admission limits (Wave E3, SRouter #6): per-model context pre-flight plus
// token-budget reservation, evaluated at the chat gate before any upstream
// dial. The estimator is the existing contextFit char rule, so this module
// adds no second tokenizer opinion.
//
// False-positive law (the whole risk of this lane): a model whose context
// window cannot be proven from registry-side capability metadata is UNKNOWN
// here, and unknown models always pass. DEFAULT_CAPABILITIES carries a 200k
// floor for every model, so reading contextWindow off getCapabilitiesForModel
// would refuse legal traffic on a guess. Known-ness is therefore derived
// directly: an exact PROVIDER_CAPABILITIES entry, an exact
// MODEL_CAPABILITIES entry, or a PATTERN_CAPABILITIES glob match.

import { estimateHistoryCost } from "./contextFit.js";
import { parseModel } from "./model.js";
import { matchPattern } from "../providers/pricing.js";
import {
  MODEL_CAPABILITIES,
  PATTERN_CAPABILITIES,
  PROVIDER_CAPABILITIES,
} from "../providers/capabilities.js";

function knownWindow(provider, model) {
  if (!provider || !model) return null;
  const prov = PROVIDER_CAPABILITIES?.[provider];
  if (prov?.[model]?.contextWindow) return prov[model].contextWindow;
  if (MODEL_CAPABILITIES?.[model]?.contextWindow) return MODEL_CAPABILITIES[model].contextWindow;
  for (const entry of PATTERN_CAPABILITIES || []) {
    if (entry?.caps?.contextWindow && entry.pattern && matchPattern(entry.pattern, model)) {
      return entry.caps.contextWindow;
    }
  }
  return null;
}

export function estimateRequestTokens(body) {
  try {
    const n = estimateHistoryCost(body);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/**
 * Admission verdict for one chat request.
 * @param {object} args.body request body (messages/input/contents shapes)
 * @param {string} args.modelStr client model string ("provider/model" for direct lanes)
 * @param {object} [args.key] resolved API key row (tokenBudgetDaily axis)
 * @param {number} [args.tokensUsedToday] ledger tokens already spent in the window
 * @param {(msg:string)=>void} [args.logInfo] estimate logger; called on every known-model check
 * @returns {{ok:boolean, status?:number, code?:string, message?:string,
 *            estimateTokens:number, contextWindow:number|null, known:boolean}}
 */
export function checkAdmission({ body, modelStr, key = null, tokensUsedToday = 0, logInfo = null } = {}) {
  const estimateTokens = estimateRequestTokens(body);
  const parsed = (() => { try { return parseModel(modelStr); } catch { return null; } })();
  const contextWindow = parsed?.provider && parsed?.model
    ? knownWindow(parsed.provider, parsed.model)
    : null;
  const known = contextWindow !== null;
  try {
    logInfo?.(`admission estimate=${estimateTokens} model=${modelStr || "?"} window=${contextWindow ?? "unknown"}`);
  } catch { /* logging never gates */ }

  if (!known) return { ok: true, estimateTokens, contextWindow: null, known: false };

  if (estimateTokens > contextWindow) {
    return {
      ok: false,
      status: 400,
      code: "context_length_exceeded",
      message: `Estimated ${estimateTokens} input tokens exceeds the ${contextWindow} token context window for ${modelStr} (admission_limits)`,
      estimateTokens,
      contextWindow,
      known: true,
    };
  }

  const budget = Number(key?.tokenBudgetDaily);
  if (Number.isFinite(budget) && budget > 0) {
    const used = Number(tokensUsedToday) || 0;
    if (used + estimateTokens > budget) {
      return {
        ok: false,
        status: 429,
        code: "budget_exceeded",
        message: `Token budget reservation refused: ${used} used today + ${estimateTokens} estimated exceeds the ${budget} daily token budget (admission_limits)`,
        estimateTokens,
        contextWindow,
        known: true,
      };
    }
  }

  return { ok: true, estimateTokens, contextWindow, known: true };
}
