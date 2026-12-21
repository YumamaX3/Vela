"use client";

import { useGatewayState } from "./layouts/GatewayState";
import PropTypes from "prop-types";

export default function StatusBeacon({ className = "" }) {
  const { version } = useGatewayState();
  if (!version) return null;
  const info = {
    current: version.currentVersion,
    latest: version.latestVersion,
    hasUpdate: version.hasUpdate,
    offline: version.offline,
  };

  // The dot's color/glow class — the instrument's truth at a glance.
  const dotClass = info?.offline
    ? "bg-warning/80"
    : info?.hasUpdate
      ? "bg-primary"
      : "bg-success";

  const label = info?.hasUpdate && info.current && info.latest
    ? `${info.current} → ${info.latest}`
    : info?.current
      ? info.current
      : "";

  // Update available → the whole chip is a link to the release notes.
  const Chip = info?.hasUpdate && info.latest ? "a" : "div";
  const chipProps = info?.hasUpdate && info.latest
    ? {
        href: `https://github.com/YumamaX3/Vela/releases/tag/${info.latest.startsWith("v") ? info.latest : `v${info.latest}`}`,
        target: "_blank",
        rel: "noopener noreferrer",
        title: "Open release notes",
      }
    : { title: info?.offline ? "Cannot reach the update horizon" : "Vela version" };

  return (
    <Chip
      {...chipProps}
      className={`hidden md:flex items-center gap-2 h-7 px-2.5 rounded-md border border-border bg-surface/60 text-2xs font-medium text-text-muted motion-control hover:border-primary/40 hover:text-text-main ${className}`}
    >
      <span className={`relative flex size-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
      {label && <span className="font-mono tracking-tight">{label}</span>}
      {info?.hasUpdate && (
        <span className="material-symbols-outlined text-sm text-primary" aria-hidden="true">
          north_east
        </span>
      )}
      <span className="sr-only">
        {info?.offline
          ? "Status: cannot reach the update horizon"
          : info?.hasUpdate
            ? `Update available: ${info.current} to ${info.latest}`
            : "All systems nominal"}
      </span>
    </Chip>
  );
}

StatusBeacon.propTypes = {
  className: PropTypes.string,
};
