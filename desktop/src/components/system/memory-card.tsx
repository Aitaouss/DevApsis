import { MemoryStick } from "lucide-react";

import { UtilizationChart } from "@/components/system/utilization-chart";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useMemoryInfo } from "@/hooks/use-memory-info";
import { useMetricHistory } from "@/hooks/use-metric-history";
import { formatBytes } from "@/lib/format-bytes";

export function MemoryCard() {
  const {
    data,
    dataUpdatedAt,
    failureCount,
    isFetching,
    isFetchedAfterMount,
    isLoadingError,
    isPending,
    isRefetchError,
    isSuccess,
    refetch,
  } = useMemoryInfo();

  const hasRam = data !== undefined && Number.isFinite(data.total) && data.total > 0;
  const reportedUsage = data?.usage;
  const usage =
    hasRam &&
    typeof reportedUsage === "number" &&
    Number.isFinite(reportedUsage) &&
    reportedUsage >= 0 &&
    reportedUsage <= 100
      ? reportedUsage
      : null;
  const refreshFailed = isRefetchError || (data !== undefined && failureCount > 0);
  const lastRefresh = dataUpdatedAt > 0 ? new Date(dataUpdatedAt) : null;
  const receivedAt = isSuccess && isFetchedAfterMount ? dataUpdatedAt : 0;
  const history = useMetricHistory(usage, receivedAt, { min: 0, max: 100 });
  const { average, peak, sampleCount, durationMs } = history;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MemoryStick aria-hidden="true" className="size-4" />
          Memory monitoring
        </CardTitle>
        <CardDescription>Physical memory and swap usage.</CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        {(isLoadingError || refreshFailed) && (
          <div className="space-y-3">
            <p role="status" className="text-sm text-destructive">
              {refreshFailed
                ? "Memory refresh failed. Showing the last successful readings."
                : "Failed to retrieve memory information."}
            </p>
            <Button
              variant="outline"
              aria-label="Retry memory refresh"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              Retry
            </Button>
          </div>
        )}

        {isPending && (
          <div className="space-y-3" role="status">
            <span className="sr-only">Loading memory information.</span>
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-2 w-full" />
          </div>
        )}

        {data && (
          <>
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="text-sm text-muted-foreground">Memory utilization</span>
                {usage === null ? (
                  <span className="text-sm font-medium">Unavailable</span>
                ) : (
                  <span className="text-3xl font-semibold tabular-nums">
                    {usage === 0 ? "0" : usage.toFixed(1)}%
                  </span>
                )}
              </div>

              {usage !== null && (
                <div
                  className="h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Memory utilization"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={usage}
                >
                  <div
                    className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-500"
                    style={{ width: `${usage}%` }}
                  />
                </div>
              )}

              <p className="text-sm text-muted-foreground tabular-nums">
                {hasRam
                  ? `${formatBytes(data.used)} used of ${formatBytes(data.total)}`
                  : "Physical memory is unavailable."}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-4 border-t pt-4 lg:grid-cols-4">
              {[
                { label: "Total physical memory", bytes: data.total },
                { label: "Used memory", bytes: data.used },
                { label: "Available memory", bytes: data.available, detail: "Usable by apps" },
                { label: "Free memory", bytes: data.free, detail: "Currently unused" },
              ].map(({ label, bytes, detail }) => (
                <div key={label} className="min-w-0 space-y-1">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="break-words text-sm font-medium tabular-nums">
                    {hasRam ? formatBytes(bytes) : "Unavailable"}
                  </dd>
                  {detail && <dd className="text-xs text-muted-foreground">{detail}</dd>}
                </div>
              ))}
            </dl>

            <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2">
              <div className="space-y-1">
                <dt className="text-xs text-muted-foreground">Swap</dt>
                <dd className="text-sm font-medium tabular-nums">
                  {data.swapTotal === 0
                    ? "No swap capacity reported"
                    : `${formatBytes(data.swapUsed)} used of ${formatBytes(data.swapTotal)}`}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-xs text-muted-foreground">Last successful refresh</dt>
                <dd className="text-sm font-medium tabular-nums">
                  {lastRefresh ? (
                    <time dateTime={lastRefresh.toISOString()} title={lastRefresh.toLocaleString()}>
                      {lastRefresh.toLocaleTimeString()}
                    </time>
                  ) : "Unavailable"}
                </dd>
              </div>
            </dl>

            <section aria-label="RAM utilization history" className="space-y-4 border-t pt-4">
              <h3 className="text-sm font-medium">RAM utilization history</h3>
              <dl className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <dt className="text-xs text-muted-foreground">Average</dt>
                  <dd className="text-xl font-semibold tabular-nums">
                    {average === null ? "—" : `${average.toFixed(1)}%`}
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-xs text-muted-foreground">Peak</dt>
                  <dd className="text-xl font-semibold tabular-nums">
                    {peak === null ? "—" : `${peak.toFixed(1)}%`}
                  </dd>
                </div>
              </dl>

              <UtilizationChart history={history} metric="RAM" />

              <div className="flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground">
                <span>Last {durationMs / 1000} seconds</span>
                <span>{sampleCount} retained {sampleCount === 1 ? "sample" : "samples"}</span>
              </div>
            </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
