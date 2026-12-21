"use client";

import { useEffect, useState } from "react";
import { logger } from "@/lib/clientLogger.js";
import { usePageVisible } from "@/shared/hooks/usePageVisible";

function liveFields(data) {
  return {
    activeRequests: data.activeRequests,
    recentRequests: data.recentRequests,
    errorProvider: data.errorProvider,
    pending: data.pending,
    perProvider: data.perProvider,
  };
}

export function useUsageStream(period) {
  const [snapshot, setSnapshot] = useState(null);
  const [stream, setStream] = useState(null);
  const [failure, setFailure] = useState(null);
  const visible = usePageVisible();

  useEffect(() => {
    if (!visible) return undefined;
    const controller = new AbortController();
    fetch(`/api/usage/stats?period=${encodeURIComponent(period)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setSnapshot({ period, data });
        setFailure(null);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setFailure(period);
        logger.warn("USEUSAGESTREAM", "Usage stats failed to load", error.message);
      });

    // REST owns period totals. The stream can supply live fields immediately,
    // even while the first period-filtered snapshot is still in flight.
    const source = new EventSource(`/api/usage/stream?period=${encodeURIComponent(period)}`);
    let latest = null;
    source.onopen = () => {
      if (!controller.signal.aborted) setStream({ period, connected: true, data: latest });
    };
    source.onmessage = (event) => {
      if (controller.signal.aborted) return;
      try {
        latest = liveFields(JSON.parse(event.data));
        setStream({ period, connected: true, data: latest });
      } catch (error) {
        logger.error("USEUSAGESTREAM", "Could not read the usage stream", error);
      }
    };
    source.onerror = () => {
      if (!controller.signal.aborted) setStream({ period, connected: false, data: latest });
    };

    return () => {
      controller.abort();
      source.close();
    };
  }, [period, visible]);

  const totals = snapshot?.period === period ? snapshot.data : null;
  const live = stream?.period === period ? stream.data : null;
  return {
    stats: totals ? { ...totals, ...live } : live,
    loading: !snapshot && failure !== period,
    fetching: !!snapshot && !totals && failure !== period,
    connected: visible && stream?.period === period ? stream.connected : null,
  };
}

export default useUsageStream;
