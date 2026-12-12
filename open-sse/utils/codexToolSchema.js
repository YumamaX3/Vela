// Codex-specific tool JSON Schema compatibility.
//
// `https://chatgpt.com/backend-api/codex/responses` validates every function
// tool's `parameters` with a regex engine that does not implement Unicode
// property escapes. A `pattern` such as
//
//   "^(?!__.*__$)[^\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\"\\\\./\\[\\]]{1,200}$"
//
// is a perfectly valid ECMAScript `u`-mode regex, but Codex answers
//
//   400 Invalid schema for function 'Artifact': '^\p{Cc}...' is not a 'regex'
//   param: tools[0].parameters
//
// The request is deterministically malformed for this provider, so every
// account fails identically and the combo pays a full failover before landing
// somewhere that accepts it (#3922).
//
// Scope guardrail (#3667): this is NOT a global schema sanitizer. Providers
// that do support `\p{...}` keep the constraint untouched — the strip runs only
// on the Codex dispatch path, and only on `pattern` strings that actually
// contain a property escape. Everything else in the schema (including valid
// patterns) passes through byte-identical.

// `\p{...}` / `\P{...}` with an odd number of preceding backslashes — an even
// count means the backslash itself is escaped, so `\\p{Cc}` is a literal "p".
const UNICODE_PROPERTY_ESCAPE = /(^|[^\\])(\\\\)*\\[pP]\{/;

export function hasUnicodePropertyEscape(pattern) {
  // Fast path (ADR-004 upgrade-as-you-fold, perf law): a property escape
  // literally begins with a backslash, so a value carrying none can never
  // match — skip the regex entirely. Behavior-identical to the test below;
  // it bounds the per-pattern cost of clean schemas to a single scan.
  if (typeof pattern !== "string" || !pattern.includes("\\")) return false;
  return UNICODE_PROPERTY_ESCAPE.test(pattern);
}

// A lookahead or lookbehind outside a character class is also rejected by
// Codex. The scan skips escaped characters and class interiors, so a literal
// "(?=" inside a class does not trigger a strip.
function hasLookaround(pattern) {
  if (typeof pattern !== "string") return false;
  let inCharacterClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === "\\") {
      i++;
    } else if (inCharacterClass) {
      if (char === "]") inCharacterClass = false;
    } else if (char === "[") {
      inCharacterClass = true;
    } else if (char === "(" && /^\(\?<?[=!]/.test(pattern.slice(i, i + 4))) {
      return true;
    }
  }
  return false;
}

// Copy-on-write walk: returns the original reference when nothing changed, so
// untouched schemas keep object identity and callers can cheaply detect a no-op.
// `properties` is special-cased because its keys are arbitrary property *names*
// (which may themselves be "pattern" or "properties") and must never be read as
// schema keywords; every other key recurses as an ordinary schema node.
function stripNode(node, stats) {
  if (Array.isArray(node)) {
    let changed = false;
    const next = node.map((item) => {
      const cleaned = stripNode(item, stats);
      if (cleaned !== item) changed = true;
      return cleaned;
    });
    return changed ? next : node;
  }
  if (!node || typeof node !== "object") return node;

  let changed = false;
  const next = {};
  for (const [key, value] of Object.entries(node)) {
    if ((key === "pattern" && (hasUnicodePropertyEscape(value) || hasLookaround(value))) || key === "uniqueItems") {
      stats.removed++;
      changed = true;
      continue;
    }
    if ((key === "properties" || key === "$defs" || key === "definitions") && value && typeof value === "object" && !Array.isArray(value)) {
      let mapChanged = false;
      const mapped = {};
      for (const [entryKey, entrySchema] of Object.entries(value)) {
        const cleaned = stripNode(entrySchema, stats);
        if (cleaned !== entrySchema) mapChanged = true;
        mapped[entryKey] = cleaned;
      }
      if (mapChanged) changed = true;
      next[key] = mapChanged ? mapped : value;
      continue;
    }
    if (key === "default" || key === "enum") {
      next[key] = value;
      continue;
    }
    const cleaned = stripNode(value, stats);
    if (cleaned !== value) changed = true;
    next[key] = cleaned;
  }
  return changed ? next : node;
}

// Remove only the `pattern` constraints Codex's validator rejects.
// Returns the same reference when the schema is already compatible.
export function stripCodexUnsupportedPatterns(schema, stats = { removed: 0 }) {
  return stripNode(schema, stats);
}
