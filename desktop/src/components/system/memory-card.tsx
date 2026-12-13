import { ChevronDown, MemoryStick } from "lucide-react";

import { UtilizationCard } from "@/components/system/utilization-card";
import { useMemoryInfo } from "@/hooks/use-memory-info";
import { useMetricHistory } from "@/hooks/use-metric-history";
import { formatBytes } from "@/lib/format-bytes";
import { monitoringInterval, monitoringRefreshFailed } from "@/lib/monitoring";

export function MemoryCard({ now }: { now: number }) {
  const { data, dataUpdatedAt, failureCount, isFetching, isLoadingError, isPending, isRefetchError, refetch } = useMemoryInfo();
  const hasRam = data !== undefined && Number.isFinite(data.total) && data.total > 0;
  const reportedUsage = data?.usage;
  const usage = hasRam && typeof reportedUsage === "number" && Number.isFinite(reportedUsage) &&
    reportedUsage >= 0 && reportedUsage <= 100 ? reportedUsage : null;
  const history = useMetricHistory("memory", usage, data?.sampledAt ?? null, now);
  const refreshFailed = monitoringRefreshFailed(data !== undefined, isRefetchError, failureCount);

  return (
    <UtilizationCard
      title="Memory"
      metric="RAM"
      icon={MemoryStick}
      usage={usage}
      history={history}
      collecting={isPending}
      loadingFailed={isLoadingError}
      refreshFailed={refreshFailed}
      isFetching={isFetching}
      retry={() => void refetch({ cancelRefetch: false })}
      description={data && (hasRam ? `${formatBytes(data.used)} of ${formatBytes(data.total)} used` : "Physical memory is unavailable")}
      timing={data && { sampledAt: data.sampledAt, receivedAt: dataUpdatedAt, now, interval: monitoringInterval.memory, available: hasRam }}
    >
      {data && (
        <details className="group border-t pt-1.5">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded-sm px-1 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden="true" className="size-3.5 group-open:rotate-180" />
            Memory details
          </summary>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 pt-2">
            <div>
              <dt className="text-xs text-muted-foreground">Available memory</dt>
              <dd className="text-xs font-medium tabular-nums">{hasRam ? formatBytes(data.available) : "Unavailable"}</dd>
              <dd className="text-xs text-muted-foreground">Usable by apps</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Free memory</dt>
              <dd className="text-xs font-medium tabular-nums">{hasRam ? formatBytes(data.free) : "Unavailable"}</dd>
              <dd className="text-xs text-muted-foreground">Currently unused</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">Swap</dt>
              <dd className="text-xs font-medium tabular-nums">
                {data.swapTotal === 0 ? "No swap capacity reported" : `${formatBytes(data.swapUsed)} used of ${formatBytes(data.swapTotal)}`}
              </dd>
            </div>
          </dl>
        </details>
      )}
    </UtilizationCard>
  );
}
