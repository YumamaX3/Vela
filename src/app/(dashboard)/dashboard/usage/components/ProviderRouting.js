"use client";

import { Card } from "@/shared/components";
import { useProviders } from "../hooks/useProviders";
import { t } from "../lib/t";
import ProviderTopology from "./ProviderTopology";

export default function ProviderRouting({ stats, selectedProvider, onProviderClick }) {
  const providers = useProviders();
  return (
    <Card title={t("Provider Topology")} subtitle={t("Select a provider to view its requests.")} padding="sm" className="overflow-hidden">
      <ProviderTopology
        providers={providers}
        activeRequests={stats?.activeRequests || []}
        lastProvider={stats?.recentRequests?.[0]?.provider || ""}
        errorProvider={stats?.errorProvider || ""}
        perProvider={stats?.perProvider || {}}
        selectedProvider={selectedProvider}
        onProviderClick={onProviderClick}
      />
    </Card>
  );
}
