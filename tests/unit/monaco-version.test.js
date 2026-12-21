// The Monaco the BROWSER runs is the one this repo pins.
//
// @monaco-editor/react never loads the monaco-editor package from node_modules —
// its loader fetches Monaco from a CDN at a version hardcoded inside
// @monaco-editor/loader. A constant `MONACO_VERSION` existed "pinning" that copy
// while nothing consumed it, so package.json, the constant and the browser all
// named different releases (0.58.0 / 0.57.0 / 0.55.1).
//
// This guard holds the three together and proves the WIRING by behaviour: the
// real loader, configured exactly as the page configures it, is driven to fetch
// and the URL it reaches for is read off the script it creates.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MONACO_VERSION, MONACO_VS_PATH, loadEditorModule } from "../../src/shared/constants/monaco.js";

const require = createRequire(import.meta.url);
// require.resolve lands on a package's "main" ENTRY (monaco-editor: min/vs/index.js),
// so walk up to the directory that owns package.json.
const pkg = (name) => {
  let dir = path.dirname(require.resolve(name));
  while (!fs.existsSync(path.join(dir, "package.json")) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
};

const created = [];
beforeEach(() => {
  created.length = 0;
  // Only what the loader touches before its first network act: it builds a
  // <script src> for `${paths.vs}/loader.js` and appends it to the document.
  vi.stubGlobal("document", {
    createElement: () => ({ set src(v) { this._src = v; }, get src() { return this._src; } }),
    body: { appendChild: (el) => { created.push(el); return el; } },
    head: { appendChild: (el) => { created.push(el); return el; } },
    getElementsByTagName: () => [],
  });
  vi.stubGlobal("window", { document: globalThis.document });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The page's own loader — the ONE home of the wiring. translator/page.js
// imports this same function through next/dynamic; the guard drives it directly.

describe("monaco pin — package.json, the installed tree and the constant agree", () => {
  it("MONACO_VERSION equals the monaco-editor version package.json declares", () => {
    const declared = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")).dependencies["monaco-editor"];
    expect(MONACO_VERSION).toBe(declared.replace(/^[~^]/, ""));
  });

  it("MONACO_VERSION equals the monaco-editor version actually installed", () => {
    expect(MONACO_VERSION).toBe(pkg("monaco-editor").version);
  });

  it("the path handed to the loader names that version", () => {
    expect(MONACO_VS_PATH).toBe(`https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min/vs`);
  });
});

describe("monaco pin — the wired loader reaches for the pinned release", () => {
  it("is not the loader's own hardcoded default (the pin must be wired, never inherited)", () => {
    const loaderDefault = require("@monaco-editor/loader/lib/es/config/index.js").default.paths.vs;
    expect(MONACO_VS_PATH).not.toBe(loaderDefault);
  });

  it("the PAGE'S OWN loader wiring sends the real loader to the pinned release", async () => {
    // Exactly what the translator page does: load the editor module (which
    // configures its loader), then let that loader fetch.
    const mod = await loadEditorModule();
    const initPromise = mod.loader.init();
    initPromise?.cancel?.();

    const scripts = created.filter((el) => el && typeof el.src === "string");
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts[0].src).toBe(`${MONACO_VS_PATH}/loader.js`);
    expect(scripts[0].src).toContain(`monaco-editor@${MONACO_VERSION}/`);
  });

  // The loader is ONE shared instance and initialises once per process, so an
  // "unconfigured loader" cannot be started beside the configured one here; that
  // half is pinned by the default-is-not-the-pin case above.
});
