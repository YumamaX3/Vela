/**
 * Fleet Status Panel — per-provider proxy fleet view with real-time fitness
 */
"use client";

import { useState, useEffect } from "react";
import { Badge, Card } from "@/shared/components";
import { logger } from "@/lib/clientLogger.js";

export default function FleetStatusPanel({ providerId, proxyPools }) {
  const [fitnessData, setFitnessData] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadFitness() {
      try {
        const res = await fetch(`/api/proxy-pools/fitness?provider=${providerId}`);
        const data = await res.json();
        if (data.fitness) {
          setFitnessData(data.fitness.filter(f => f.provider === providerId));
        }
      } catch (err) {
        logger.warn("PROVIDERS", "load failed:", err.message);
      } finally {
        setLoading(false);
      }
    }
    loadFitness();
  }, [providerId]);

  const getStatusBadge = (score, unfitReason) => {
    if (unfitReason) {
      return <Badge variant="error" size="sm">Unfit: {unfitReason}</Badge>;
    }
    if (score >= 0.7) return <Badge variant="success" size="sm">Fit</Badge>;
    if (score >= 0.4) return <Badge variant="warning" size="sm">Caution</Badge>;
    return <Badge variant="error" size="sm">Poor</Badge>;
  };

  if (loading) {
    return (
      <Card title="Fleet Status" subtitle="Loading fitness data...">
        <div className="space-y-2">
          {[0, 1].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded bg-surface-2" />
          ))}
        </div>
      </Card>
    );
  }

  if (fitnessData.length === 0) {
    return (
      <Card title="Fleet Status" subtitle="No proxy pools bound">
        <p className="text-sm text-text-muted">
          Bind a proxy pool to this provider to see its live fitness here.
        </p>
      </Card>
    );
  }

  return (
    <Card title="Fleet Status" subtitle={`Real-time fitness for ${providerId}`}>
      <div className="space-y-2">
        {fitnessData.map((f) => (
          <div key={`${f.poolId}|${f.provider}`} className="flex items-center justify-between p-2 bg-surface-2 rounded">
            <div>
              <p className="font-medium text-sm">{f.poolId}</p>
              <p className="text-xs text-text-muted">
                Score: {(f.score * 100).toFixed(0)}% |
                Success: {f.successCount} | Fail: {f.failureCount}
              </p>
            </div>
            {getStatusBadge(f.score, f.unfitReason)}
          </div>
        ))}
      </div>
    </Card>
  );
}
