// @monaco-editor/react does not load the monaco-editor package from node_modules:
// its loader fetches Monaco from a CDN at a version hardcoded in @monaco-editor/loader
// (0.55.1 as of loader 1.7.0). This constant is the ONE source of the version the
// browser actually runs — translator/page.js points the loader at it before the
// editor mounts, and tests/unit/monaco-version.test.js holds it equal to the
// monaco-editor version in package.json so the two can never drift apart again.
//
// What this pin does NOT fix, recorded so no one assumes it does: no monaco-editor
// release ships a dompurify outside the advisory range <=3.4.18 (0.55.1 → 3.2.7,
// 0.57.0 → 3.4.15, 0.58.0 → 3.4.17). The exposure is bounded by USE — this
// editor renders plain text and JSON only, never untrusted HTML through Monaco's
// markdown/hover surfaces, which is what the template-bypass advisory needs.
export const MONACO_VERSION = "0.58.0";
export const MONACO_VS_PATH = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min/vs`;

/**
 * Load `@monaco-editor/react` and point ITS loader at the pinned Monaco first.
 * `@monaco-editor/react` re-exports the very loader instance its Editor uses, so
 * configuring that export is configuring the copy the editor will fetch — and it
 * must happen before any editor mounts. This is the one home of the wiring: the
 * translator page calls it through next/dynamic, and the guard drives this same
 * function, so the two can never drift apart.
 */
export const loadEditorModule = () =>
  import("@monaco-editor/react").then((mod) => {
    mod.loader.config({ paths: { vs: MONACO_VS_PATH } });
    return mod;
  });
