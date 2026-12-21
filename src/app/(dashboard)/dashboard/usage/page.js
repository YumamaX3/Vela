"use client";

import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import PageShell from "@/shared/components/layouts/PageShell";
import { Button, Card, CardSkeleton, RoomState, TabBar } from "@/shared/components";
import { useMetrics } from "./hooks/useMetrics";
import { useUsageStream } from "./hooks/useUsageStream";
import { formatCost, formatNumber } from "./lib/formatSummary";
import { t } from "./lib/t";
import styles from "./Usage.module.css";

const TrafficArea = dynamic(() => import("./components/TrafficArea"), {
  loading: () => <div className={styles.chartPlaceholder} aria-busy="true" />,
});
const ProviderRouting = dynamic(() => import("./components/ProviderRouting"), {
  loading: () => <CardSkeleton />,
});
const RequestDetailsTab = dynamic(() => import("./components/RequestDetailsTab"), {
  loading: () => <CardSkeleton />,
});

const PERIOD_OPTIONS = [
  ["today", "Today"],
  ["24h", "24 hours"],
  ["7d", "7 days"],
  ["14d", "14 days"],
  ["30d", "30 days"],
  ["60d", "60 days"],
  ["all", "All time"],
];

const TABS = [
  { id: "overview", label: "Overview", icon: "insights" },
  { id: "routing", label: "Provider Topology", icon: "hub" },
  { id: "requests", label: "Request Details", icon: "receipt_long" },
];

const KPI_METRICS = [
  { key: "requests", label: "Requests", format: (n) => Math.round(n).toLocaleString() },
  { key: "promptTokens", label: "Input Tokens", format: formatNumber },
  { key: "cachedTokens", label: "Cached Tokens", format: formatNumber },
  { key: "completionTokens", label: "Output Tokens", format: formatNumber },
  { key: "cost", label: "Est. Cost", format: formatCost },
];

const CHART_METRICS = [
  ["requests", "Requests"],
  ["totalTokens", "Tokens"],
  ["cost", "Est. Cost"],
];

function updateLocation(key, value) {
  const url = new URL(window.location.href);
  url.searchParams.set(key, value);
  window.history.replaceState(window.history.state, "", url);
}

function KpiBand({ period }) {
  const { data, loading, error, refetch } = useMetrics("kpis", `period=${period}`, "", 15_000);

  if (error && !data) {
    return <RoomState state="error" title={t("The usage KPIs could not load")} description={error} retry={refetch} />;
  }
  if (loading) {
    return (
      <div className={styles.metrics} aria-busy="true">
        {KPI_METRICS.map(({ key }) => <div className={styles.metricSkeleton} key={key} />)}
      </div>
    );
  }

  return (
    <dl className={styles.metrics}>
      {KPI_METRICS.map(({ key, label, format }) => {
        const { value = 0, previous = 0 } = data?.[key] || {};
        const delta = previous > 0 ? Math.round(((value - previous) / previous) * 100) : null;
        const tokens = (data?.promptTokens?.value || 0) + (data?.completionTokens?.value || 0);
        const costPerMillion = tokens && value ? formatCost((value / tokens) * 1_000_000) : "";
        return (
          <div className={styles.metric} data-primary={key === "requests" || undefined} key={key}>
            <dt>{t(label)}</dt>
            <dd className={styles.metricValue} data-i18n-skip>{format(value)}</dd>
            {delta !== null && (
              <dd className={styles.metricPrevious}>
                {t("{change} vs. previous period", { change: `${delta > 0 ? "+" : ""}${delta}%` })}
              </dd>
            )}
            {key !== "cost" && previous > 0 && (
              <dd className={styles.metricPrevious}>{t("{value} previous", { value: formatNumber(previous) })}</dd>
            )}
            {key === "cost" && costPerMillion && (
              <dd className={styles.metricPrevious}>{t("{cost} per million tokens", { cost: costPerMillion })}</dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

function TrafficCard({ period }) {
  const [metric, setMetric] = useState("requests");
  const metricLabel = CHART_METRICS.find(([id]) => id === metric)?.[1];
  return (
    <Card padding="sm" className={styles.surface}>
      <div className={styles.cardHeading}>
        <h2 className="font-semibold">{t("Traffic")}</h2>
        <select
          className={styles.select}
          value={metric}
          aria-label={t("Traffic metric")}
          onChange={(event) => setMetric(event.target.value)}
        >
          {CHART_METRICS.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
        </select>
      </div>
      <TrafficArea period={period} metric={metric} metricLabel={t(metricLabel)} />
    </Card>
  );
}

function timeAgo(timestamp) {
  const t = timestamp ? new Date(timestamp).getTime() : NaN;
  if (!Number.isFinite(t)) return "";
  const diff = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diff < 60) return `${diff}s`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86400)}d`;
}

function RankedList({ period, metric, dimension, title, subtitle, icon, valueFmt }) {
  const { data, loading, error, refetch } = useMetrics(
    "breakdown",
    `period=${period}&dimension=${dimension}&metric=${metric}`
  );

  const items = useMemo(() => {
    if (!Array.isArray(data?.items)) return [];
    return data.items.slice(0, 14);
  }, [data]);

  const max = Math.max(...items.map((i) => i.value || 0), 1);

  return (
    <Card title={title} subtitle={subtitle} icon={icon} padding="md">
      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-5 animate-pulse rounded bg-surface-2" />
          ))}
        </div>
      ) : error && items.length === 0 ? (
        <RoomState
          state="error"
          title={t("This ranking could not load")}
          description={error}
          retry={refetch}
        />
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-sm text-text-muted">
          {t("No requests recorded for this period yet.")}
        </p>
      ) : (
        <div className="flex flex-col">
          {items.map((item, i) => (
            <div
              key={item[dimension] || i}
              className="flex items-center gap-3 border-b border-border-subtle py-2.5 last:border-b-0"
            >
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-md text-2xs font-bold ${
                  i < 3 ? "bg-brand-500/10 text-brand-700 dark:text-brand-300" : "bg-surface-2 text-text-muted"
                }`}
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-text-main" title={item[dimension]}>
                  {item[dimension] || "unknown"}
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-brand-500 motion-fill"
                    style={{ width: `${((item.value || 0) / max) * 100}%` }}
                  />
                </div>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-text-main">
                {valueFmt ? valueFmt(item.value) : formatNumber(item.value)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function LiveActivity({ requests = [], connected = null, onRequests }) {
  const rows = (Array.isArray(requests) ? requests : []).slice(0, 14);

  return (
    <Card
      title={t("Live Activity")}
      padding="md"
      action={
        <span className={styles.liveStatus} role="status">
          <span
            className={`h-2 w-2 rounded-full ${
              connected === null ? "bg-text-subtle" : connected ? "bg-success" : "bg-danger"
            }`}
            aria-hidden="true"
          />
          {connected === null ? t("Connecting") : connected ? t("Live") : t("Offline")}
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-text-muted">
          {t(connected === false ? "Live updates are temporarily unavailable." : "No live requests yet.")}
        </p>
      ) : (
        <div className={styles.liveRows}>
          {rows.map((r, i) => {
            const ok = !r.status || r.status === "ok" || r.status === "success";
            return (
              <div
                key={r.id || `${r.timestamp}-${r.model}-${i}`}
                className={styles.liveRow}
              >
                <span
                  role="img"
                  aria-label={ok ? t("Success") : r.status}
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    ok ? "bg-success" : r.status ? "bg-danger" : "bg-warning"
                  }`}
                />
                <span className={styles.liveModel} title={r.model}>
                  {r.model}
                </span>
                <span className={styles.liveProvider}>{r.provider}</span>
                <span className={styles.liveTokens}>
                  {formatNumber(r.promptTokens)}↑ {formatNumber(r.cachedTokens)}◎ {formatNumber(r.completionTokens)}↓
                </span>
                <span className={styles.liveTime}>
                  {timeAgo(r.timestamp)}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <Button variant="ghost" size="sm" icon="arrow_forward" onClick={onRequests}>
        {t("Request Details")}
      </Button>
    </Card>
  );
}

export default function UsagePage() {
  return (
    <Suspense fallback={<CardSkeleton />}>
      <UsagePageInner />
    </Suspense>
  );
}

function UsagePageInner() {
  const searchParams = useSearchParams();
  const queryPeriod = searchParams?.get("period");
  const period = PERIOD_OPTIONS.some(([id]) => id === queryPeriod) ? queryPeriod : "today";
  const queryTab = searchParams?.get("tab");
  const tab = TABS.some(({ id }) => id === queryTab) ? queryTab : "overview";

  const { stats, connected } = useUsageStream(period);
  const [selectedProvider, setSelectedProvider] = useState("");
  const [hasOpenedRequests, setHasOpenedRequests] = useState(tab === "requests");

  function changeTab(nextTab) {
    if (nextTab === "requests") setHasOpenedRequests(true);
    updateLocation("tab", nextTab);
  }

  function showProviderRequests(provider) {
    setSelectedProvider(provider);
    changeTab("requests");
  }

  return (
    <PageShell
      title={t("Usage")}
      subtitle={t("Review gateway traffic, estimated cost and individual requests.")}
      icon="insights"
      className="min-w-0"
      bodyClassName={styles.body}
      actions={
        <label className={styles.period}>
          <span>{t("Time range")}</span>
          <select className={styles.select} value={period} onChange={(event) => updateLocation("period", event.target.value)}>
            {PERIOD_OPTIONS.map(([id, label]) => <option value={id} key={id}>{t(label)}</option>)}
          </select>
        </label>
      }
    >
      <TabBar
        tabs={TABS.map((entry) => ({ ...entry, label: t(entry.label) }))}
        active={tab}
        onChange={changeTab}
        ariaLabel={t("Usage sections")}
      />
      <section role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" hidden={tab !== "overview"}>
        {tab === "overview" && (
          <div className={styles.body}>
            <KpiBand period={period} />
            <div className={styles.overview}>
              <TrafficCard period={period} />
              <LiveActivity requests={stats?.recentRequests} connected={connected} onRequests={() => changeTab("requests")} />
            </div>
            <div className={styles.ranks}>
              <RankedList period={period} metric="requests" dimension="model" title={t("Top Models")} subtitle={t("By request count")} />
              <RankedList period={period} metric="cost" dimension="model" title={t("Top Spenders")} subtitle={t("Models by estimated cost")} valueFmt={formatCost} />
            </div>
          </div>
        )}
      </section>
      <section role="tabpanel" id="panel-routing" aria-labelledby="tab-routing" hidden={tab !== "routing"}>
        {tab === "routing" && <ProviderRouting stats={stats} selectedProvider={selectedProvider} onProviderClick={showProviderRequests} />}
      </section>
      <section role="tabpanel" id="panel-requests" aria-labelledby="tab-requests" hidden={tab !== "requests"}>
        {(tab === "requests" || hasOpenedRequests) && <RequestDetailsTab provider={selectedProvider} />}
      </section>
    </PageShell>
  );
}
