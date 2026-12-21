"use client";

import { useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usePageVisible } from "@/shared/hooks/usePageVisible";
import { RoomState } from "@/shared/components";
import { useMetrics } from "../hooks/useMetrics";
import { formatCost, formatNumber } from "../lib/formatSummary";
import { t } from "../lib/t";
import styles from "../Usage.module.css";

export default function TrafficArea({ period, metric, metricLabel }) {
  const fillId = useId();
  const visible = usePageVisible();
  const granularity = period === "today" || period === "24h" ? "1h" : "1d";
  const { data, loading, error, refetch } = useMetrics(
    "timeseries",
    `period=${period}&metric=${metric}&granularity=${granularity}`
  );

  const points = useMemo(() => {
    if (!Array.isArray(data?.points)) return [];
    return data.points.map((p) => ({
      t: p.t,
      label: fmtTick(p.t, granularity),
      value: p.value || 0,
    }));
  }, [data, granularity]);

  if (loading) {
    return <div className="h-[220px] animate-pulse rounded-xl bg-surface-2" />;
  }

  if (error && points.length === 0) {
    return (
      <RoomState
        state="error"
        title={t("The traffic chart could not load")}
        description={error}
        retry={refetch}
      />
    );
  }

  if (points.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-xl border border-border-subtle bg-surface-2 text-sm text-text-muted">
        {t("No traffic data for this period")}
      </div>
    );
  }

  return (
    <div className={styles.chart} data-paused={!visible || undefined} key={`${period}/${metric}`}>
    <ResponsiveContainer width="100%" height={250}>
      <AreaChart data={points} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.12} vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 10, fill: "var(--color-text-muted)" }}
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
        />
        <YAxis
          tick={{ fontSize: 10, fill: "var(--color-text-muted)" }}
          tickLine={false}
          axisLine={false}
          width={40}
          tickFormatter={metric === "cost" ? formatCost : formatNumber}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: "var(--color-bg)",
            border: "1px solid var(--color-border)",
            borderRadius: "10px",
            fontSize: "12px",
          }}
          formatter={(value) => [metric === "cost" ? formatCost(value) : Number(value).toLocaleString(), metricLabel]}
        />
        <Area
          type="monotone"
          dataKey="value"
          stroke="var(--color-primary)"
          strokeWidth={2.5}
          fill={`url(#${fillId})`}
          isAnimationActive={false}
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--color-bg)" }}
        />
      </AreaChart>
    </ResponsiveContainer>
    </div>
  );
}

function fmtTick(t, granularity) {
  const d = new Date(t);
  if (!Number.isFinite(d.getTime())) return "";
  if (granularity === "1h") {
    return `${String(d.getHours()).padStart(2, "0")}:00`;
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

