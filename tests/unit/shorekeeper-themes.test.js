// The theme register and its contrast ledger. Every theme paints over a scheme
// block, so a theme's own overrides must keep text readable on the ground it sets.
import { describe, it, expect } from "vitest";
import { THEMES, DEFAULT_THEME_ID, isDarkThemeId, themeById, SYSTEM_THEME } from "@/shared/constants/themes";

// WCAG 2 relative luminance and contrast ratio over sRGB hex.
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

// The text colours each scheme block provides, and the ground each theme sets.
const SCHEME_TEXT = {
  dark: { text: "#E8ECF2", muted: "#98A2B3" },
  light: { text: "#0C1117", muted: "#5A6472" },
};
const THEME_GROUND = {
  "abyssal-harbor": "#0E1830",
  "moonlit-tide": "#141C2A",
  "astral-bloom": "#171430",
  "black-shores": "#0A0E16",
  "high-contrast": "#121212",
  "dawnlit-shore": "#FFFFFF",
  "light-mist": "#FFFFFF",
};

describe("theme register", () => {
  it("names eight selectable themes counting system, with unique ids", () => {
    const ids = [...THEMES.map((t) => t.id), SYSTEM_THEME.id];
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(8);
  });

  it("the register's default id is a real theme that reads dark", () => {
    expect(themeById(DEFAULT_THEME_ID)).toBeTruthy();
    expect(isDarkThemeId(DEFAULT_THEME_ID)).toBe(true);
  });

  it("layout's pre-paint scheme mirror equals the register (no silent drift)", async () => {
    const { themeSchemebyId } = await import("@/shared/constants/themes");
    const layoutSrc = (await import("node:fs")).readFileSync("src/app/layout.js", "utf8");
    const m = layoutSrc.match(/var SCHEME = (\{[^}]+\});/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m[1])).toEqual(themeSchemebyId());
  });

  it("system follows the OS in both directions", () => {
    expect(isDarkThemeId("system", true)).toBe(true);
    expect(isDarkThemeId("system", false)).toBe(false);
  });

  it("legacy ids still resolve (a stored value from before the register)", () => {
    expect(isDarkThemeId("dark")).toBe(true);
    expect(isDarkThemeId("light")).toBe(false);
  });

  it("unknown ids fall back to the default rather than going undefined", () => {
    expect(isDarkThemeId("no-such-theme")).toBe(true);
  });

  it("light-scheme themes read light", () => {
    for (const t of THEMES.filter((x) => x.scheme === "light")) {
      expect(isDarkThemeId(t.id)).toBe(false);
    }
  });
});

describe("theme contrast ledger", () => {
  for (const theme of THEMES) {
    const ground = THEME_GROUND[theme.id];
    const ink = SCHEME_TEXT[theme.scheme];
    it(`${theme.id}: body text clears AA (4.5) on its ground`, () => {
      expect(contrast(ink.text, ground)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${theme.id}: muted text clears AA (4.5) on its ground`, () => {
      expect(contrast(ink.muted, ground)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
