// The Shorekeeper theme register. One row per selectable theme; `scheme` says
// which token shore (light or dark) it builds on, so a theme only overrides the
// few hues that make it itself and inherits the rest from its scheme block.
// `system` is not a row: it follows the operating system's preference.
export const THEMES = [
  { id: "abyssal-harbor", label: "Abyssal Harbor", scheme: "dark", swatch: "#8FD3FF" },
  { id: "moonlit-tide", label: "Moonlit Tide", scheme: "dark", swatch: "#C9D6E3" },
  { id: "astral-bloom", label: "Astral Bloom", scheme: "dark", swatch: "#C4A7E7" },
  { id: "black-shores", label: "Black Shores", scheme: "dark", swatch: "#4FA8FF" },
  { id: "dawnlit-shore", label: "Dawnlit Shore", scheme: "light", swatch: "#F2C9A0" },
  { id: "light-mist", label: "Light Mist", scheme: "light", swatch: "#DCEBFD" },
  { id: "high-contrast", label: "High Contrast", scheme: "dark", swatch: "#FFFFFF" },
];

export const SYSTEM_THEME = { id: "system", label: "System" };
export const THEME_IDS = THEMES.map((t) => t.id);
export const DEFAULT_THEME_ID = "abyssal-harbor";

export function themeById(id) {
  if (id === SYSTEM_THEME.id) return SYSTEM_THEME;
  return THEMES.find((t) => t.id === id) || null;
}

// Does this theme id mean dark right now? `system` asks the OS; anything else
// reads its register row's scheme. Unknown ids fall back to the default theme.
export function isDarkThemeId(id, systemPrefersDark = false) {
  // Legacy ids from before the register: a stored "dark"/"light" still means it.
  if (id === "dark") return true;
  if (id === "light") return false;
  if (id === SYSTEM_THEME.id) return systemPrefersDark;
  const theme = themeById(id) || themeById(DEFAULT_THEME_ID);
  return theme.scheme === "dark";
}

// id → scheme, for the inline pre-paint script (which cannot import modules).
export function themeSchemebyId() {
  return Object.fromEntries(THEMES.map((t) => [t.id, t.scheme]));
}
