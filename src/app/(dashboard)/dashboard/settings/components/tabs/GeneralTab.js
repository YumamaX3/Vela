"use client";

import { useState } from "react";
import Card from "@/shared/components/Card";
import LanguageSwitcher from "@/shared/components/LanguageSwitcher";
import Select from "@/shared/components/Select";
import { setClientLogTheme } from "@/lib/clientLogger.js";
import { useTheme } from "@/shared/hooks/useTheme";
import { THEMES, SYSTEM_THEME } from "@/shared/constants/themes";
import { LOCALE_COOKIE, LOCALE_NAMES, normalizeLocale } from "@/i18n/config";
import { translate } from "@/i18n/runtime";
import StatusLine from "../StatusLine";
import styles from "../../settings.module.css";

function getLocaleFromCookie() {
  if (typeof document === "undefined") return "en";
  const cookie = document.cookie.split(";").find((c) => c.trim().startsWith(`${LOCALE_COOKIE}=`));
  return normalizeLocale(cookie ? decodeURIComponent(cookie.split("=")[1]) : "en");
}

const THEME_OPTIONS = [...THEMES, SYSTEM_THEME];
const LOGBOOK_VOICES = [
  { value: "themed", label: "Themed" },
  { value: "plain", label: "Plain" },
];

function Appearance() {
  const { theme, setTheme } = useTheme();
  const [locale, setLocale] = useState(getLocaleFromCookie);
  const [langOpen, setLangOpen] = useState(false);

  return (
    <Card className={styles.appearance}>
      <h2>{translate("Appearance")}</h2>
      <p className="mt-1 text-sm text-text-muted">{translate("Applies to this browser only.")}</p>
      <div className={styles.themes} role="group" aria-label={translate("Theme")}>
        {THEME_OPTIONS.map(({ id, label, swatch, scheme }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTheme(id)}
            aria-pressed={theme === id}
            className={styles.theme}
          >
            <span
              className={styles.swatch}
              data-scheme={scheme}
              style={{ "--swatch": swatch }}
              aria-hidden="true"
            />
            {translate(label)}
            {theme === id && (
              <span className={`material-symbols-outlined ${styles.check}`} aria-hidden="true">check</span>
            )}
          </button>
        ))}
      </div>

      <button
        type="button"
        className={styles.language}
        aria-haspopup="dialog"
        aria-expanded={langOpen}
        onClick={() => setLangOpen(true)}
      >
        {translate("Display language")}
        <span data-i18n-skip="true">{LOCALE_NAMES[locale]}</span>
        <span className="material-symbols-outlined text-lg" aria-hidden="true">chevron_right</span>
      </button>
      {langOpen && (
        <LanguageSwitcher
          hideTrigger
          isOpen
          onClose={(next) => {
            setLangOpen(false);
            setLocale(next);
          }}
        />
      )}
    </Card>
  );
}

export default function GeneralTab({ deck }) {
  const [error, setError] = useState("");
  const { settings, loading, patch, pending } = deck;

  async function saveLogTheme(value) {
    setError("");
    const result = await patch({ logTheme: value }, ["logTheme"]);
    if (result.ok) setClientLogTheme(value);
    else setError(result.error);
  }

  return (
    <div className={styles.general}>
      <Appearance />
      <Card>
        <h2>{translate("Logbook")}</h2>
        <p className="mt-1 mb-4 text-sm text-text-muted">
          {translate("Choose plain text for log pipelines.")}
        </p>
        <Select
          aria-label={translate("Logbook voice")}
          options={LOGBOOK_VOICES}
          value={settings.logTheme === "plain" ? "plain" : "themed"}
          onChange={(e) => saveLogTheme(e.target.value)}
          disabled={loading || !!deck.loadError || !!pending.logTheme}
        />
        <StatusLine status={{ type: "error", message: error }} className="mt-2" />
      </Card>
      <Card>
        <h2>{translate("Database")}</h2>
        <p className="mt-1 mb-4 text-sm text-text-muted">
          {translate("Default SQLite location")}
        </p>
        <code className="block bg-surface-2 p-3 rounded-xl break-all text-sm">~/.vela/db/data.sqlite</code>
      </Card>
    </div>
  );
}
