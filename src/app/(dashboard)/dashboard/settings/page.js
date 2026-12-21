"use client";

import { lazy, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import TabBar from "@/shared/components/TabBar";
import { translate } from "@/i18n/runtime";
import useSettingsDeck from "./hooks/useSettingsDeck";
import SettingsMasthead from "./components/SettingsMasthead";
import SettingsPanel from "./components/SettingsPanel";
import GeneralTab from "./components/tabs/GeneralTab";
import styles from "./settings.module.css";

// Keep General on the entry path. The backup tools, SSO editor and other
// panels are separate chunks, first requested when the operator opens them.
const sections = [
  { id: "general", label: "General", icon: "tune", Panel: GeneralTab },
  { id: "access", label: "Access", icon: "lock", Panel: lazy(() => import("./components/tabs/AccessTab")) },
  { id: "sso", label: "Single Sign-On", icon: "vpn_key", Panel: lazy(() => import("./components/tabs/SsoTab")) },
  { id: "routing", label: "Routing", icon: "alt_route", Panel: lazy(() => import("./components/tabs/RoutingTab")) },
  { id: "network", label: "Network", icon: "wifi", Panel: lazy(() => import("./components/tabs/NetworkTab")) },
  { id: "data", label: "Data", icon: "database", Panel: lazy(() => import("./components/tabs/DataTab")) },
  { id: "billing", label: "Billing", icon: "payments", Panel: lazy(() => import("./components/tabs/BillingTab")) },
  { id: "advanced", label: "Advanced", icon: "settings_applications", Panel: lazy(() => import("./components/tabs/AdvancedTab")) },
];

function openTab(id) {
  const url = new URL(window.location.href);
  if (id === "general") url.searchParams.delete("tab");
  else url.searchParams.set("tab", id);
  window.history.replaceState(null, "", url);
}

function SettingsSections({ deck }) {
  // Next syncs native replaceState with the query, including links followed
  // within the same route. A single source also keeps deep links hydration-safe.
  const requested = useSearchParams().get("tab");
  const active = sections.some(({ id }) => id === requested) ? requested : "general";
  const warn = !deck.loading && !deck.loadError && (!deck.requireLogin || !deck.hasPassword);
  const tabs = sections.map(({ id, label, icon }) => ({
    id, label: translate(label), icon,
    ...(id === "access" && warn && {
      badge: 1,
      tone: "warn",
      badgeTitle: !deck.requireLogin
        ? translate("No password is required to open this dashboard")
        : translate("A password is required but none has been set"),
    }),
  }));

  return (
    <>
      <div className={styles.nav}>
        <TabBar tabs={tabs} active={active} onChange={openTab} ariaLabel={translate("Settings sections")} />
      </div>
      <div>
        {sections.map(({ id, Panel }) => (
          <SettingsPanel key={id} id={id} active={active === id}>
            <Panel deck={deck} />
          </SettingsPanel>
        ))}
      </div>
    </>
  );
}

export default function SettingsPage() {
  const deck = useSettingsDeck();
  return (
    <div className={styles.settings}>
      <SettingsMasthead deck={deck} />
      <Suspense fallback={<p role="status" className="text-sm text-text-muted">{translate("Loading settings…")}</p>}>
        <SettingsSections deck={deck} />
      </Suspense>
    </div>
  );
}
