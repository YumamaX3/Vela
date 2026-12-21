// @vitest-environment happy-dom
//
// The runtime i18n walks every text node on each route change and refetches the
// locale file each time. In an English session `translate()` returns every text
// unchanged, so that whole walk — and the subtree observer behind it — was
// spent for nothing.
//
// What is lawful to skip and what is not, pinned on the real module in happy-dom:
//   • init in English: no walk, no observer, no locale fetch.
//   • init in another tongue: the walk runs, the observer is armed.
//   • a locale file is fetched ONCE per locale, not once per navigation.
//   • reload ALWAYS walks, English included — switching BACK to English is
//     undone by that walk alone, which writes each node's stored original text
//     back. (The upstream hunk carried a skip here that would strand the page
//     in its previous tongue; that shape is deliberately not ported.)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loggerWarn = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@/lib/clientLogger.js", () => ({ logger: loggerWarn }));

const EN = "Display language";
const ID = "Bahasa tampilan";
const fetchMock = vi.fn();

let runtime;

async function boot(cookieLocale) {
  vi.resetModules();
  document.cookie = `${cookieLocale ? `locale=${cookieLocale}` : "locale=en"}; path=/`;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) => {
    if (url === "/i18n/literals/id.json") {
      return { ok: true, json: async () => ({ [EN]: ID }) };
    }
    return { ok: false, json: async () => { throw new Error("404"); } };
  });
  runtime = await import("@/i18n/runtime");
  return runtime;
}

function page() {
  document.body.innerHTML = `<nav><span data-i18n-skip="true">${EN}</span><button>${EN}</button></nav>`;
}

// Each boot() resets modules, so the runtime's `observer` is reborn empty and
// the next case arms ANOTHER MutationObserver on the same document.body — the
// real runtime never stacks them (one module, one lifetime). Without this a
// stale observer from a non-English case keeps translating the next case's
// nodes in its old tongue. Every observer a case arms is released at its end.
const armedObservers = [];
const CountingObserver = class extends MutationObserver {
  constructor(cb) {
    super(cb);
    armedObservers.push(this);
  }
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("MutationObserver", CountingObserver);
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
});
afterEach(() => {
  for (const observer of armedObservers.splice(0)) observer.disconnect();
  document.body.innerHTML = "";
  document.cookie = "locale=; path=/; max-age=0";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("runtime i18n: an English session spends nothing", () => {
  it("init in English takes no tree walk, installs no observer, fetches no file", async () => {
    const r = await boot("en");
    page();
    const walks = vi.spyOn(document, "createTreeWalker");
    const observes = vi.spyOn(window, "MutationObserver");
    await r.initRuntimeI18n();
    expect(walks).not.toHaveBeenCalled();
    expect(observes.mock.results.some((x) => x.type === "return")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reload in English walks exactly once (the walk that undoes a switch) and changes nothing", async () => {
    const r = await boot("en");
    page();
    await r.initRuntimeI18n();
    const walks = vi.spyOn(document, "createTreeWalker");
    await r.reloadTranslations();
    expect(walks).toHaveBeenCalledTimes(1);
    expect(document.querySelector("button").textContent).toBe(EN);
  });

  it("init in another tongue walks the DOM and translates, skipping data-i18n-skip", async () => {
    const r = await boot("id");
    page();
    await r.initRuntimeI18n();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector("button").textContent).toBe(ID);
    expect(document.querySelector("span").textContent).toBe(EN);
  });

  it("the locale file is fetched ONCE per locale, not once per navigation", async () => {
    const r = await boot("id");
    page();
    await r.initRuntimeI18n();
    await r.reloadTranslations();
    await r.reloadTranslations();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector("button").textContent).toBe(ID);
  });

  it("a node added after init is still translated (the observer is armed in a non-English session)", async () => {
    const r = await boot("id");
    page();
    await r.initRuntimeI18n();
    const late = document.createElement("p");
    late.textContent = EN;
    document.body.appendChild(late);
    await new Promise((res) => setTimeout(res, 20));
    expect(late.textContent).toBe(ID);
  });

  it("switching BACK to English restores the original text", async () => {
    const r = await boot("id");
    page();
    await r.initRuntimeI18n();
    expect(document.querySelector("button").textContent).toBe(ID);

    document.cookie = "locale=en; path=/";
    await r.reloadTranslations();
    expect(document.querySelector("button").textContent).toBe(EN);
  });

  it("a failed locale load is not cached: the next navigation retries it", async () => {
    const r = await boot("id");
    page();
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => { throw new Error("boom"); } });
    await r.initRuntimeI18n();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector("button").textContent).toBe(EN);

    await r.reloadTranslations();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(document.querySelector("button").textContent).toBe(ID);
  });

  it("switching from English to a tongue AFTER init arms the observer and translates", async () => {
    const r = await boot("en");
    page();
    await r.initRuntimeI18n();
    expect(document.querySelector("button").textContent).toBe(EN);

    document.cookie = "locale=id; path=/";
    await r.reloadTranslations();
    expect(document.querySelector("button").textContent).toBe(ID);

    const late = document.createElement("p");
    late.textContent = EN;
    document.body.appendChild(late);
    await new Promise((res) => setTimeout(res, 20));
    expect(late.textContent).toBe(ID);
  });
});
