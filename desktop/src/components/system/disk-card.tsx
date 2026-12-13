import { ChevronDown, HardDrive } from "lucide-react";

import { MonitoringTimestamps } from "@/components/system/monitoring-timestamps";
import { monitoringInterval, monitoringRefreshFailed } from "@/lib/monitoring";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useDiskInfo } from "@/hooks/use-disk-info";
import { formatBytes } from "@/lib/format-bytes";
import type { DiskInfo } from "@/types/system.types";

const visibleVolumeCount = 3;

function formatCapacity(bytes: number | null) {
  return bytes === null ? "Unavailable" : formatBytes(bytes);
}

function DiskVolume({ disk }: { disk: DiskInfo }) {
  const name = disk.name ?? "Unnamed volume";
  const usage = disk.usage;
  const usageText = usage === null ? null : `${usage === 0 || usage === 100 ? usage : usage.toFixed(1)}%`;

  const capacity = disk.used === null
    ? (disk.total === null ? "Capacity unavailable" : `${formatCapacity(disk.total)} total · used capacity unavailable`)
    : `${formatCapacity(disk.used)} of ${formatCapacity(disk.total)} used`;

  return (
    <li>
      <details className="group">
        <summary className="grid min-w-0 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-sm px-1 py-2.5 hover:bg-muted/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @3xl/overview:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.7fr)_auto] [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <p className="text-sm font-medium wrap-anywhere">{name}</p>
            <p className="font-mono text-xs text-muted-foreground wrap-anywhere">
              {disk.mountPoint ?? "Mount point unavailable"}
            </p>
          </div>
          <div className="col-start-1 row-start-2 min-w-0 space-y-1 @3xl/overview:col-start-2 @3xl/overview:row-start-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs tabular-nums">
              <span className="text-muted-foreground">{capacity}</span>
              {usageText === null
                ? <span className="text-muted-foreground">Utilization unavailable</span>
                : <span className="font-medium"><span className="sr-only">Utilization </span>{usageText}</span>}
            </div>
            {usage !== null && (
              <div role="progressbar" aria-label={`${name} storage utilization${disk.mountPoint ? ` at ${disk.mountPoint}` : ""}`}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage} className="h-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${usage}%` }} />
              </div>
            )}
          </div>
          <div className="col-start-2 row-start-2 text-right text-xs text-muted-foreground tabular-nums @3xl/overview:col-start-3 @3xl/overview:row-start-1">
            {disk.available === null ? "Available capacity unavailable" : `${formatCapacity(disk.available)} available`}
          </div>
          <div className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-1.5 @3xl/overview:col-start-4">
            {disk.isReadOnly && <Badge variant="outline">Read-only</Badge>}
            {disk.isRemovable && <Badge variant="outline">Removable</Badge>}
            <span className="sr-only">Volume details</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
          </div>
        </summary>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-muted/40 px-3 py-2 mb-2 text-xs">
          <div className="min-w-0">
            <dt className="text-muted-foreground">Filesystem</dt>
            <dd className="font-mono font-medium wrap-anywhere">{disk.fileSystem ?? "Unavailable"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-muted-foreground">Media kind</dt>
            <dd className="font-medium">{disk.kind?.toUpperCase() ?? "Unknown"}</dd>
          </div>
        </dl>
      </details>
    </li>
  );
}

export function DiskCard({ now }: { now: number }) {
  const {
    data,
    dataUpdatedAt,
    failureCount,
    isFetching,
    isLoadingError,
    isPending,
    isRefetchError,
    refetch,
  } = useDiskInfo();

  const refreshFailed = monitoringRefreshFailed(data !== undefined, isRefetchError, failureCount);
  const mountCounts = new Map<string, number>();
  const volumes = (data?.disks ?? []).map((disk) => {
    // Distinct non-UTF-8 paths can have the same display text.
    const mount = disk.mountPoint ?? "";
    const count = mountCounts.get(mount) ?? 0;
    mountCounts.set(mount, count + 1);
    return <DiskVolume key={`${count}:${mount}`} disk={disk} />;
  });
  const remainingCount = volumes.length - visibleVolumeCount;

  return (
    <Card size="sm" className="min-w-0 gap-2 rounded-lg">
      <CardHeader className="gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <HardDrive aria-hidden="true" className="size-4 text-primary" />
            Mounted storage
          </h2>
          {data && (
            <MonitoringTimestamps sampledAt={data.sampledAt} receivedAt={dataUpdatedAt} now={now}
              interval={monitoringInterval.disk} failed={refreshFailed} compact />
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-2">
        {(isLoadingError || refreshFailed) && (
          <div className="space-y-3">
            <p role="status" className="text-sm text-destructive">
              {refreshFailed
                ? "Disk refresh failed. Showing the last successful results."
                : "Failed to retrieve mounted volumes."}
            </p>
            <Button
              variant="outline"
              aria-label="Retry disk refresh"
              disabled={isFetching}
              onClick={() => void refetch({ cancelRefetch: false })}
            >
              Retry
            </Button>
          </div>
        )}

        {isPending && (
          <div className="space-y-3" role="status">
            <span className="sr-only">Loading mounted volumes.</span>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-5 w-52 max-w-full" />
            <Skeleton className="h-2 w-full" />
          </div>
        )}

        {data !== undefined && (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
              <p className="font-medium">{data.disks.length} mounted {data.disks.length === 1 ? "volume" : "volumes"}</p>
              <p className="text-muted-foreground">Volumes can share APFS capacity. Available space may include reclaimable storage.</p>
            </div>

            {volumes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No mounted volumes were reported.</p>
            ) : (
              <ul aria-label="Mounted volumes" className="divide-y border-t">
                {volumes.slice(0, visibleVolumeCount)}
              </ul>
            )}

            {remainingCount > 0 && (
              <details className="group rounded-lg border">
                <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                  <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
                  {remainingCount} additional {remainingCount === 1 ? "volume" : "volumes"}
                </summary>
                <ul aria-label="Additional mounted volumes" className="divide-y border-t px-3">
                  {volumes.slice(visibleVolumeCount)}
                </ul>
              </details>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
