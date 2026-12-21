"use client";

import Link from "next/link";
import { translate } from "@/i18n/runtime";
import { useEffect, useMemo, useState } from "react";
import BaseAddress from "../components/BaseAddress";
import EndpointShore from "../components/EndpointShore";
import styles from "../components/Endpoint.module.css";
import LiveRequestPulse from "../components/LiveRequestPulse";
import { useEndpoint } from "../EndpointProvider";
import { ENDPOINT_LENSES } from "../lib/endpointDoors";
import SectionCard from "../../proxy/components/SectionCard";
import { postureOf } from "../lib/keyFormat";

/** One posture tile — the count, its label, and the tone that carries it. */
function PostureTile({ label, count, tone }) {
  const toneClass = {
    emerald: "text-emerald-700 dark:text-emerald-400",
    amber: "text-amber-700 dark:text-amber-400",
    red: "text-red-700 dark:text-red-300",
    muted: "text-text-muted",
  }[tone] || "text-text-main";
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{translate(label)}</span>
      <span className={`text-xl font-semibold tabular-nums ${toneClass}`}>{count ?? "—"}</span>
    </div>
  );
}

/** A recent request's time — compact, no locale drift. */
export default function HubClient() {
  const c = useEndpoint();

  // Recent activity — the same 200-row ring the Log Harbor reads, sliced here.
  // Not in the store on purpose: the request log is a separate current from the
  // fleet, and a store field for it would carry every request into every shore
  // that selects the fleet. This card is the hub's only consumer.
  const [logs, setLogs] = useState({ status: "loading", rows: [] });

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/usage/request-logs", { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (res.ok) {
          const rows = await res.json();
          setLogs({ status: "ok", rows: Array.isArray(rows) ? rows : [] });
        } else {
          setLogs({ status: "error", rows: [] });
        }
      } catch {
        if (!controller.signal.aborted) setLogs({ status: "error", rows: [] });
      }
    })();
    return () => {
      controller.abort();
    };
  }, []);

  // One pass over the loaded keys. The usage stream updates independently.
  const counts = useMemo(() => {
    if (c.loading || c.error) return {};
    const result = { active: 0, paused: 0, expiring: 0, expired: 0, scoped: 0, limited: 0, idle: 0 };
    for (const key of c.keys) {
      result[postureOf(key)]++;
      if (key.allowedModels?.length) result.scoped++;
      if (key.rateLimitRpm != null || key.tokenBudgetDaily != null || key.spendCapDailyCents != null) result.limited++;
      if (!c.keyUsage[key.id]) result.idle++;
    }
    return result;
  }, [c.loading, c.error, c.keys, c.keyUsage]);
  const ready = !c.loading && !c.error;

  return (
    <EndpointShore
      section="hub"
      error={c.error}
      onRetry={c.reload}
    >
      <BaseAddress />
      <nav className={styles.destinations} aria-label={translate("Endpoint sections")}>
        {ENDPOINT_LENSES.map((door) => {
          const chip = ready && typeof door.chip === "function" ? door.chip(c) : null;
          return (
            <Link
              key={door.href}
              href={door.href}
              className="group"
            >
              <span className={styles.glyph}>
                <span className="material-symbols-outlined text-xl" aria-hidden="true">
                  {door.icon}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-text-main">{translate(door.label)}</span>
                  {chip ? <span className="text-2xs text-text-muted">{chip}</span> : null}
                </span>
                <span className="mt-1 block text-xs text-text-muted">{translate(door.blurb)}</span>
              </span>
              <span
                className="material-symbols-outlined text-lg text-text-subtle motion-control group-hover:translate-x-0.5"
                aria-hidden="true"
              >
                arrow_forward
              </span>
            </Link>
          );
        })}
      </nav>

      <SectionCard title={translate("Key status")} icon="vpn_key" count={ready ? c.keys.length : null}>
        <div className={styles.census}>
          <PostureTile label="Active" count={counts.active} tone="emerald" />
          <PostureTile label="Paused" count={counts.paused} tone={counts.paused ? "amber" : "muted"} />
          <PostureTile label="Expiring" count={counts.expiring} tone={counts.expiring ? "amber" : "muted"} />
          <PostureTile label="Expired" count={counts.expired} tone={counts.expired ? "red" : "muted"} />
          <PostureTile label="Model restrictions" count={counts.scoped} />
          <PostureTile label="Usage limits" count={counts.limited} />
          <PostureTile label="No traffic in window" count={counts.idle} />
          <PostureTile label="Controls to set" count={ready ? c.missingControls : null} tone={c.missingControls ? "amber" : "muted"} />
        </div>
        <p className="text-xs text-text-muted">{translate("Calculated from keys loaded in this browser.")}</p>
      </SectionCard>

      {/* The live pulse — the gateway's heartbeat, additive by law. */}
      <LiveRequestPulse period={c.usagePeriod} />

      <SectionCard
        title="Recent requests"
        icon="route"
        count={logs.status === "ok" ? `${logs.rows.length}` : null}
        description="The gateway's newest decisions — key, model, and outcome. The full trace lives in the Log Harbor."
        actions={
          <Link
            href="/dashboard/usage"
            className="text-xs font-medium text-brand-500 underline decoration-dotted underline-offset-2"
          >
            View usage
          </Link>
        }
      >
        {logs.status === "loading" ? (
          <p className="text-xs text-text-muted">Reading the request ring…</p>
        ) : logs.status === "error" ? (
          <p className="text-xs text-text-muted">The request log could not be read right now — this is a failed read, not an empty one.</p>
        ) : logs.rows.length === 0 ? (
          <p className="text-xs text-text-muted">No requests yet — the gateway has served nothing since its last boot.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left">
              <thead>
                <tr className="border-b border-border-subtle text-2xs uppercase tracking-wide text-text-muted">
                  <th className="px-4 py-1.5 font-medium">When</th>
                  <th className="px-4 py-1.5 font-medium">Account</th>
                  <th className="px-4 py-1.5 font-medium">Model</th>
                  <th className="px-4 py-1.5 font-medium">Outcome</th>
                  <th className="px-4 py-1.5 text-right font-medium">Tokens (in/out)</th>
                </tr>
              </thead>
              <tbody>
                {logs.rows.slice(0, 8).map((r, i) => {
                  // The wire is a STRING array, not objects: getRecentLogs
                  // returns "HH:MM:SS | model | PROVIDER | account | in | out
                  // | status" (the same rows the Log Harbor and
                  // RequestLogger parse). Split once per row and read the
                  // parts — every object-field read on a string was
                  // undefined, which dashed every column and let the
                  // outcome ternary print "ok" for every row.
                  const parts = typeof r === "string" ? r.split(" | ") : [];
                  if (parts.length < 7) return null;
                  const status = parts[6];
                  const failed = status.includes("FAILED") || status.includes("REFUSED");
                  const succeeded = status.includes("OK");
                  return (
                  <tr key={i} className="border-b border-border-subtle last:border-b-0">
                    <td className="px-4 py-1.5 text-2xs text-text-muted">{parts[0]}</td>
                    <td className="px-4 py-1.5 text-xs text-text-main truncate max-w-[150px]" title={parts[3]}>{parts[3]}</td>
                    <td className="max-w-[220px] truncate px-4 py-1.5 text-xs text-text-muted" title={parts[1]}>
                      {parts[1]}
                    </td>
                    <td className="px-4 py-1.5">
                      {failed ? (
                        <span className="text-2xs font-medium text-red-500">refused</span>
                      ) : succeeded ? (
                        <span className="text-2xs font-medium text-emerald-700 dark:text-emerald-400">ok</span>
                      ) : (
                        <span className="text-2xs font-medium text-amber-700 dark:text-amber-400">{status.toLowerCase()}</span>
                      )}
                    </td>
                    <td className="px-4 py-1.5 text-right text-2xs tabular-nums text-text-muted">
                      {parts[4]} / {parts[5]}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </EndpointShore>
  );
}
