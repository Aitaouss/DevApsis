import type { LucideIcon } from "lucide-react";
import { lazy, Suspense, type ReactNode } from "react";

import { MonitoringTimestamps } from "@/components/system/monitoring-timestamps";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { MetricHistory } from "@/lib/metric-history";

const UtilizationChart = lazy(() =>
  import("@/components/system/utilization-chart").then(({ UtilizationChart }) => ({ default: UtilizationChart })),
);

type UtilizationCardProps = {
  title: string;
  metric: "CPU" | "RAM";
  icon: LucideIcon;
  usage: number | null;
  history: MetricHistory;
  collecting: boolean;
  loadingFailed: boolean;
  refreshFailed: boolean;
  isFetching: boolean;
  retry: () => void;
  timing?: { sampledAt: number | null; receivedAt: number; now: number; interval: number; available: boolean };
  description?: string;
  children?: ReactNode;
};

function percent(value: number | null) {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

export function UtilizationCard({
  title, metric, icon: Icon, usage, history, collecting, loadingFailed, refreshFailed,
  isFetching, retry, timing, description, children,
}: UtilizationCardProps) {
  const { average, peak, durationMs, sampleCount } = history;
  const label = `${metric} utilization`;

  return (
    <Card size="sm" className="min-w-0 gap-2.5 rounded-lg">
      <CardHeader className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Icon aria-hidden="true" className="size-4 text-primary" />
          {title}
        </h2>
        <span className="text-xs text-muted-foreground">{durationMs / 1000}s history</span>
      </CardHeader>

      <CardContent className="space-y-2.5">
        {(loadingFailed || refreshFailed) && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/35 px-2 py-1.5">
            <p role="status" className="text-xs text-destructive">
              {refreshFailed ? "Refresh failed. Showing the last successful readings." : `Failed to retrieve ${title.toLowerCase()} readings.`}
            </p>
            <Button size="sm" variant="outline" aria-label={`Retry ${metric} refresh`} disabled={isFetching} onClick={retry}>Retry</Button>
          </div>
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {collecting ? (
              <Skeleton className="h-8 w-16" />
            ) : usage === null ? (
              <p className="flex min-h-8 items-center text-sm font-medium">Unavailable</p>
            ) : (
              <p className="text-3xl leading-8 font-semibold tracking-tight tabular-nums">{percent(usage)}</p>
            )}
            <p className="mt-0.5 min-h-4 text-xs text-muted-foreground">{description ?? "Current utilization"}</p>
          </div>
          <dl className="flex shrink-0 gap-3 border-l pl-3 text-right">
            {[{ label: "Average", value: average }, { label: "Peak", value: peak }].map(({ label, value }) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium tabular-nums">
                  {value === null ? <span aria-label="Unavailable">—</span> : percent(value)}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {usage !== null ? (
          <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage}
            className="h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${usage}%` }} />
          </div>
        ) : <div aria-hidden="true" className="h-1" />}

        <Suspense fallback={<div className="h-32" />}>
          <UtilizationChart history={history} metric={metric} unavailable={!collecting && usage === null} />
        </Suspense>

        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-t pt-2">
          {timing && <MonitoringTimestamps {...timing} compact failed={refreshFailed} />}
          <span className="text-xs text-muted-foreground tabular-nums">{sampleCount} {sampleCount === 1 ? "sample" : "samples"}</span>
        </div>

        {children}
      </CardContent>
    </Card>
  );
}
