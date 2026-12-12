"use client";
// General — how this instance looks and where its data lives.
//
// The old room opened with a "Local Mode" card whose title was a lie on a remote
// host (`isRemoteHost` was already measured, and only printed at the very bottom
// of a 1,710-line page). The masthead now answers that question once, honestly,
// so this tab carries only what it actually owns: theme, language, and the
// database path.
//
// The backup ACTIONS moved to Data — General tells you where the file is, Data
// is where you move it. Two tabs, two questions, no card that does both.
import { useState } from "react";
import { Card, LanguageSwitcher, Select } from "@/shared/components";
import SettingRow from "../SettingRow";
import { setClientLogTheme } from "@/lib/clientLogger.js";
import { useTheme } from "@/shared/hooks/useTheme";
import { THEMES, SYSTEM_THEME } from "@/shared/constants/themes";
import { cn } from "@/shared/utils/cn";
import { LOCALE_COOKIE, normalizeLocale } from "@/i18n/config";
import { LOCALE_FLAGS } from "@/shared/constants/locales";

function getLocaleFromCookie() {
  if (typeof document === "undefined") return "en";
  const cookie = document.cookie
    .split(";")
    .find((c) => c.trim().startsWith(`${LOCALE_COOKIE}=`));
  const value = cookie ? decodeURIComponent(cookie.split("=")[1]) : "en";
  return normalizeLocale(value);
}

const THEME_OPTIONS = [...THEMES, { ...SYSTEM_THEME, swatch: "transparent", scheme: "system" }];

// The logbook's two voices — read by the server logger and the browser shim alike.
const LOGBOOK_VOICES = [
  { value: "themed", label: "Themed" },
  { value: "plain", label: "Plain" },
];

export default function GeneralTab({ deck = {} }) {
  const { settings = {}, loading = false, patch } = deck;
  const { theme, setTheme } = useTheme();
  const [locale, setLocale] = useState(() => getLocaleFromCookie());
  const [langOpen, setLangOpen] = useState(false);

  // The write goes through the deck's one door, and names its key so only this
  // row dims while in flight. The browser shim is told after the save lands, so
  // a refused write never leaves the local voice ahead of the server's.
  const saveLogTheme = async (value) => {
    const result = await patch({ logTheme: value }, ["logTheme"]);
    if (result?.ok) setClientLogTheme(value);
  };

  return (
    <>
      <Card>
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 rounded-[10px] bg-brand-500/10 text-brand-500 shrink-0">
            <span className="material-symbols-outlined text-xl leading-none">palette</span>
          </div>
          <div>
            <h3 className="text-text-main font-semibold">Appearance</h3>
            <p className="text-sm text-text-muted mt-0.5">
              Applies to this browser only.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm text-text-main">Theme</p>
              <p className="text-sm text-text-muted mt-0.5">
                Follow the system or pin one.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0 max-w-md">
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setTheme(option.id)}
                  aria-pressed={theme === option.id}
                  title={option.label}
                  className={cn(
                    "flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-medium motion-control min-w-0",
                    theme === option.id
                      ? "border-brand-500 bg-brand-500/10 text-text-main"
                      : "border-border text-text-muted hover:text-text-main hover:border-border-strong"
                  )}
                >
                  <span
                    className="size-4 rounded-full border border-border shrink-0"
                    style={{ backgroundColor: option.swatch }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{option.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-border-subtle">
            <p className="font-medium text-sm text-text-main mb-2">Language</p>
            <button
              onClick={() => setLangOpen(true)}
              className="flex items-center justify-between w-full p-3 rounded-[10px] bg-bg border border-border-subtle hover:border-brand-500/50 motion-control"
              data-i18n-skip="true"
            >
              <span className="text-sm text-text-muted">Display language</span>
              <span className="text-2xl">{LOCALE_FLAGS[locale] || "🌐"}</span>
            </button>
          </div>
        </div>
      </Card>

      {/* The logbook's voice is a SERVER setting (the node logger reads it, the
          browser shim mirrors it), so it sits outside the browser-only Appearance
          card — changing it changes every operator's terminal, not just this tab. */}
      <Card>
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 rounded-[10px] bg-brand-500/10 text-brand-500 shrink-0">
            <span className="material-symbols-outlined text-xl leading-none">terminal</span>
          </div>
          <div>
            <h3 className="text-text-main font-semibold">Logbook</h3>
            <p className="text-sm text-text-muted mt-0.5">
              How the gateway&apos;s log lines are written.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <SettingRow
            label="Logbook voice"
            description="Themed — the Keeper's shore banners · Plain — sober text for log pipelines"
            control={
              <Select
                aria-label="Logbook voice"
                options={LOGBOOK_VOICES}
                value={(["themed", "plain"].includes(settings.logTheme) ? settings.logTheme : "themed")}
                onChange={(e) => saveLogTheme(e.target.value)}
                disabled={loading || !!deck.pending.logTheme}
                className="w-40"
              />
            }
          />
        </div>
      </Card>

      <Card>
        <div className="flex items-start gap-3 mb-4">
          <div className="p-2 rounded-[10px] bg-brand-500/10 text-brand-500 shrink-0">
            <span className="material-symbols-outlined text-xl leading-none">storage</span>
          </div>
          <div>
            <h3 className="text-text-main font-semibold">Database</h3>
            <p className="text-sm text-text-muted mt-0.5">
              Where keys, usage, sessions and settings are stored.
            </p>
          </div>
        </div>
        {/* Read-only on purpose: the location is chosen by the deployment (DATA_DIR
            / VELA_DB_MODE), never by a form in the dashboard. Editing it here would
            be a control that cannot work. */}
        <div className="p-3 rounded-[10px] bg-bg border border-border-subtle">
          <p className="font-medium text-sm text-text-main">Location</p>
          <p className="text-sm text-text-muted font-mono break-all mt-0.5">~/.vela/db/data.sqlite</p>
        </div>
      </Card>

      <LanguageSwitcher
        hideTrigger
        isOpen={langOpen}
        onClose={(next) => {
          setLangOpen(false);
          setLocale(next);
        }}
      />
    </>
  );
}
