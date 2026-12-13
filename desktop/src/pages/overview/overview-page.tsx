import { Monitor } from "lucide-react";
import { useEffect } from "react";

import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";

import { CpuCard } from "@/components/system/cpu-card";
import { DiskCard } from "@/components/system/disk-card";
import { MemoryCard } from "@/components/system/memory-card";

import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useSystemInfo } from "@/hooks/use-system-info";

import { useMonitoringClock } from "@/hooks/use-monitoring-clock";
import { metricHistoryStore } from "@/stores/metric-history.store";

export function OverviewPage() {
  const now = useMonitoringClock();
  useEffect(() => {
    metricHistoryStore.getState().prune(Date.now());
  }, [now]);

  const { data, isPending, isError, refetch } = useSystemInfo();

  const fields = [
    { label: "Hostname", value: data?.hostname },
    { label: "Operating system", value: data?.os },
    { label: "OS version", value: data?.osVersion },
    { label: "Architecture", value: data?.architecture },
    { label: "Kernel version", value: data?.kernelVersion },
    { label: "System family", value: data?.family },
    { label: "Physical cores", value: data?.physicalCores },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>

        <p className="mt-1 text-sm text-muted-foreground">
          Your development environment at a glance.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Monitor className="size-4" />
            System information
          </CardTitle>

          <CardDescription>
            Machine information retrieved from the native engine.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {isError ? (
            <div className="space-y-3">
              <p className="text-sm text-destructive">
                Failed to retrieve system information.
              </p>

              <Button variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-6 lg:grid-cols-3">
              {fields.map((field) => (
                <div key={field.label} className="min-w-0 space-y-1">
                  <p className="text-xs text-muted-foreground">{field.label}</p>

                  {isPending ? (
                    <Skeleton className="h-5 w-24" />
                  ) : (
                    <p className="break-all text-sm font-medium">
                      {field.value ?? "Unavailable"}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <CpuCard now={now} />
      <MemoryCard now={now} />
      <DiskCard now={now} />
    </div>
  );
}
