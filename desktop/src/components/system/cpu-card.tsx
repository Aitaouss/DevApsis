import { Cpu } from "lucide-react";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";

import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useCpuInfo } from "@/hooks/use-cpu-info";

import { UtilizationChart } from "@/components/system/utilization-chart";
import { useMetricHistory } from "@/hooks/use-metric-history";
import { MonitoringTimestamps } from "@/components/system/monitoring-timestamps";
import { getMonitoringFreshness, monitoringInterval, monitoringRefreshFailed } from "@/lib/monitoring";

export function CpuCard({ now }: { now: number }) {
  const { data, isPending, isFetching, isLoadingError, isRefetchError, failureCount, refetch, dataUpdatedAt } = useCpuInfo();
  const usage = data?.usage ?? null;
  const sampledAt = data?.sampledAt ?? null;
  const refreshFailed = monitoringRefreshFailed(data !== undefined, isRefetchError, failureCount);
  const freshness = getMonitoringFreshness({
    sampledAt, now, interval: monitoringInterval.cpu, available: usage !== null,
    pending: isPending || (data !== undefined && usage === null && sampledAt === null),
  });
  const history = useMetricHistory("cpu", usage, sampledAt, now);
  const { average, peak, sampleCount, durationMs } = history;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Cpu className="size-4" />
          CPU monitoring
        </CardTitle>

        <CardDescription>Real-time processor utilization.</CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        {(isLoadingError || refreshFailed) && (
          <div className="space-y-3">
            <p role="status" className="text-sm text-destructive">
              {refreshFailed
                ? "CPU refresh failed. Showing the last successful readings."
                : "Failed to retrieve CPU information."}
            </p>

            <Button variant="outline" disabled={isFetching} onClick={() => void refetch({ cancelRefetch: false })}>
              Retry
            </Button>
          </div>
        )}
        {(isPending || data !== undefined) && (
          <>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">CPU usage</span>

                {freshness === "collecting" ? (
                  <Skeleton className="h-8 w-20" />
                ) : usage === null ? (
                  <span className="text-sm text-muted-foreground">Unavailable</span>
                ) : (
                  <span className="text-3xl font-semibold tabular-nums">
                    {usage.toFixed(1)}%
                  </span>
                )}
              </div>

              {usage !== null && (
                <div
                  className="h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="CPU utilization"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={usage}
                >
                  <div className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-500"
                    style={{ width: `${usage}%` }} />
                </div>
              )}

              {freshness === "collecting" && <p className="text-xs text-muted-foreground">Collecting CPU measurements…</p>}
              {data && (
                <MonitoringTimestamps sampledAt={sampledAt} receivedAt={dataUpdatedAt} now={now}
                  interval={monitoringInterval.cpu} failed={refreshFailed} available={usage !== null} />
              )}
            </div>

            <div className="space-y-4 border-t pt-4">
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Current</p>
                  <p className="text-xl font-semibold tabular-nums text-primary">
                    {usage === null ? "—" : `${usage.toFixed(1)}%`}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Average</p>
                  <p className="text-xl font-semibold tabular-nums">
                    {average === null ? "—" : `${average.toFixed(1)}%`}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Peak</p>
                  <p className="text-xl font-semibold tabular-nums">
                    {peak === null ? "—" : `${peak.toFixed(1)}%`}
                  </p>
                </div>
              </div>

              <UtilizationChart history={history} metric="CPU" />

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Last {durationMs / 1000} seconds</span>
                <span>{sampleCount} samples collected</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-t pt-4">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Processor</p>

                <p className="text-sm font-medium">
                  {data?.brand ?? "Unavailable"}
                </p>
              </div>

              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Logical cores</p>

                <p className="text-sm font-medium tabular-nums">
                  {data?.logicalCores ?? "—"}
                </p>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
