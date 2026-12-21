"use client";

import { APP_CONFIG } from "@/shared/constants/config";
import { translate } from "@/i18n/runtime";
import StatusLine from "./StatusLine";
import styles from "../settings.module.css";

const indicators = [
  { key: "password", label: "Login required", icon: "lock" },
  { key: "sso", label: "Single sign-on", icon: "vpn_key" },
  { key: "proxy", label: "Outbound proxy", icon: "cloud" },
  { key: "recording", label: "Request recording", icon: "monitoring" },
];

export default function SettingsMasthead({ deck }) {
  const enabled = indicators.filter(({ key }) => deck.armed[key]);

  return (
    <header className={styles.heading}>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-text-main">{translate("Settings")}</h1>
        <p className="text-sm text-text-muted mt-1">
          {translate(deck.remoteHost ? "Remote instance" : "Local instance")}
          <span aria-hidden="true"> · </span>
          <span className="font-mono text-xs">v{APP_CONFIG.version}</span>
        </p>
      </div>
      {deck.loadError ? (
        <div className="flex gap-3 items-center flex-wrap">
          <StatusLine status={{ type: "error", message: deck.loadError }} />
          <button type="button" className="text-sm underline" onClick={deck.reload}>{translate("Retry")}</button>
        </div>
      ) : !deck.loading && (
        <ul aria-label={translate("Enabled settings")} className={styles.summary}>
          {enabled.length === 0 && <li>{translate("Login not required")}</li>}
          {enabled.map(({ key, icon, label }) => (
            <li key={key}>
              <span className="material-symbols-outlined text-base" aria-hidden="true">{icon}</span>
              {translate(label)}
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}
