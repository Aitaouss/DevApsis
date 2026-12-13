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

export function CpuCard() {
  const { data, isPending, isError, isSuccess, isFetchedAfterMount, refetch, dataUpdatedAt } = useCpuInfo();
  const usage = data?.usage ?? null;

  const receivedAt = isSuccess && isFetchedAfterMount ? dataUpdatedAt : 0;
  const history = useMetricHistory(usage, receivedAt, { min: 0, max: 100 });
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
        {isError ? (
          <div className="space-y-3">
            <p className="text-sm text-destructive">
              Failed to retrieve CPU information.
            </p>

            <Button variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">CPU usage</span>

                {isPending || usage === null ? (
                  <Skeleton className="h-8 w-20" />
                ) : (
                  <span className="text-3xl font-semibold tabular-nums">
                    {usage.toFixed(1)}%
                  </span>
                )}
              </div>

              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="CPU utilization"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={usage ?? undefined}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-500"
                  style={{
                    width: `${usage ?? 0}%`,
                  }}
                />
              </div>

              <p className="text-xs text-muted-foreground">
                {usage === null
                  ? "Waiting for CPU measurement..."
                  : "Refresh interval: 1 second"}
              </p>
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
