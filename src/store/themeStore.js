"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { THEME_CONFIG } from "@/shared/constants/config";
import { isDarkThemeId } from "@/shared/constants/themes";

const useThemeStore = create(
  persist(
    (set, get) => ({
      theme: THEME_CONFIG.defaultTheme,

      setTheme: (theme) => {
        set({ theme });
        applyTheme(theme);
      },

      toggleTheme: () => {
        // Flip from the theme that is VISIBLE, not from the raw setting. With
        // the default `system` on a dark-OS machine the raw value is neither
        // "dark" nor "light", so the old `currentTheme === "dark" ? … : "dark"`
        // resolved system → dark and the first click changed nothing at all,
        // while the button's own label promised light. Resolving here keeps the
        // store agreeing with `useTheme`'s `isDark`, which already derives it
        // this way.
        const newTheme = resolveIsDark(get().theme) ? "light" : "dark";
        set({ theme: newTheme });
        applyTheme(newTheme);
      },

      initTheme: () => {
        const theme = get().theme;
        applyTheme(theme);
      },
    }),
    {
      name: THEME_CONFIG.storageKey,
    }
  )
);

// Resolve whether a theme SETTING means dark right now. One source of truth:
// the register (`isDarkThemeId`) decides by scheme, `system` asks the OS, and
// the `useTheme` hook derives its `isDark` the same way. The legacy `dark`/
// `light` ids still resolve, so a stored value from before the register works.
export function resolveIsDark(theme) {
  const system = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  return isDarkThemeId(theme, system);
}

// Apply theme to document
function applyTheme(theme) {
  if (typeof window === "undefined") return;

  const root = document.documentElement;

  if (resolveIsDark(theme)) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
  // The named theme rides as an attribute; `system` and the legacy ids set none,
  // so they inherit the scheme block untouched.
  if (theme && theme !== "system" && theme !== "dark" && theme !== "light") {
    root.setAttribute("data-theme", theme);
  } else {
    root.removeAttribute("data-theme");
  }
}

export default useThemeStore;

