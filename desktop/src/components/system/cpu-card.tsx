import { Cpu } from "lucide-react";

import { UtilizationCard } from "@/components/system/utilization-card";
import type { useCpuInfo } from "@/hooks/use-cpu-info";
import { useMetricHistory } from "@/hooks/use-metric-history";
import { monitoringInterval, monitoringRefreshFailed } from "@/lib/monitoring";

export function CpuCard({ now, query }: { now: number; query: ReturnType<typeof useCpuInfo> }) {
  const { data, isPending, isFetching, isLoadingError, isRefetchError, failureCount, refetch, dataUpdatedAt } = query;
  const usage = data?.usage ?? null;
  const sampledAt = data?.sampledAt ?? null;
  const history = useMetricHistory("cpu", usage, sampledAt, now);
  const refreshFailed = monitoringRefreshFailed(data !== undefined, isRefetchError, failureCount);

  return (
    <UtilizationCard
      title="CPU"
      metric="CPU"
      icon={Cpu}
      usage={usage}
      history={history}
      collecting={isPending || (data !== undefined && usage === null && sampledAt === null)}
      loadingFailed={isLoadingError}
      refreshFailed={refreshFailed}
      isFetching={isFetching}
      retry={() => void refetch({ cancelRefetch: false })}
      timing={data && { sampledAt, receivedAt: dataUpdatedAt, now, interval: monitoringInterval.cpu, available: usage !== null }}
    />
  );
}
