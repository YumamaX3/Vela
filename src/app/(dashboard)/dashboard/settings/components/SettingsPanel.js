"use client";

import { Activity, Suspense, useState } from "react";
import { translate } from "@/i18n/runtime";
import styles from "../settings.module.css";

export default function SettingsPanel({ id, active, children }) {
  // Each tab has a real ARIA target immediately. Mount its content on first
  // visit, then preserve its state while pausing effects on inactive tabs.
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);

  return (
    <div
      id={`panel-${id}`}
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      hidden={!active}
      className={styles.panel}
    >
      {visited && (
        <Activity mode={active ? "visible" : "hidden"}>
          <Suspense fallback={<p role="status" className="text-sm text-text-muted">{translate("Loading…")}</p>}>
            {children}
          </Suspense>
        </Activity>
      )}
    </div>
  );
}
