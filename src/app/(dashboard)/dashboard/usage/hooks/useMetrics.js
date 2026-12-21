"use client";

import { useEffect, useState } from "react";
import { usePageVisible } from "@/shared/hooks/usePageVisible";

export function useMetrics(route, metricsQuery, extra = "", refreshMs = 0) {
  const url = `/api/usage/metrics/${route}?${metricsQuery}${extra ? `&${extra}` : ""}`;
  const [response, setResponse] = useState(null);
  const [retry, setRetry] = useState(0);
  const visible = usePageVisible();
  const canRequest = !refreshMs || visible;

  useEffect(() => {
    if (!canRequest) return undefined;
    const controller = new AbortController();
    let timer;

    async function load() {
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!controller.signal.aborted) setResponse({ url, data, error: null });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResponse((previous) => ({
            url,
            data: previous?.url === url ? previous.data : null,
            error: error.message,
          }));
        }
      } finally {
        if (refreshMs && !controller.signal.aborted) timer = setTimeout(load, refreshMs);
      }
    }

    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, canRequest, refreshMs, retry]);

  const current = response?.url === url ? response : null;
  return {
    data: current?.data ?? null,
    loading: current === null,
    error: current?.error ?? null,
    refetch: () => setRetry((value) => value + 1),
  };
}

export default useMetrics;
