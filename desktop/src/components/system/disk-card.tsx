import { ChevronDown, HardDrive } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  const usageText = usage === null
    ? "Unavailable"
    : `${usage === 0 || usage === 100 ? usage : usage.toFixed(1)}%`;

  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-1">
          <h3 className="font-medium wrap-anywhere">{name}</h3>
          <p className="font-mono text-xs text-muted-foreground wrap-anywhere">
            {disk.mountPoint ?? "Mount point unavailable"}
          </p>
        </div>
        {(disk.isReadOnly || disk.isRemovable) && (
          <div className="flex flex-wrap gap-1.5">
            {disk.isReadOnly && <Badge variant="outline">Read-only</Badge>}
            {disk.isRemovable && <Badge variant="outline">Removable</Badge>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm tabular-nums">
        <p className="text-muted-foreground">
          {disk.used === null
            ? (disk.total === null ? "Capacity unavailable" : `${formatCapacity(disk.total)} total. Used capacity unavailable.`)
            : `${formatCapacity(disk.used)} used of ${formatCapacity(disk.total)}`}
        </p>
        <p className="font-medium">
          <span className="sr-only">Utilization: </span>{usageText}
        </p>
      </div>

      {usage !== null && (
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label={`${name} storage utilization${disk.mountPoint ? ` at ${disk.mountPoint}` : ""}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={usage}
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${usage}%` }} />
        </div>
      )}

      <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-xs">
        <div className="min-w-0 space-y-1">
          <dt className="text-muted-foreground">Available</dt>
          <dd className="font-medium tabular-nums wrap-anywhere">{formatCapacity(disk.available)}</dd>
        </div>
        <div className="min-w-0 space-y-1">
          <dt className="text-muted-foreground">Filesystem</dt>
          <dd className="font-medium wrap-anywhere">{disk.fileSystem ?? "Unavailable"}</dd>
        </div>
        <div className="min-w-0 space-y-1">
          <dt className="text-muted-foreground">Disk kind</dt>
          <dd className="font-medium">{disk.kind?.toUpperCase() ?? "Unknown"}</dd>
        </div>
      </dl>
    </li>
  );
}

export function DiskCard() {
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

  const refreshFailed = isRefetchError || (data !== undefined && failureCount > 0);
  const lastRefresh = dataUpdatedAt > 0 ? new Date(dataUpdatedAt) : null;
  const mountCounts = new Map<string, number>();
  const volumes = (data ?? []).map((disk) => {
    // Distinct non-UTF-8 paths can have the same display text.
    const mount = disk.mountPoint ?? "";
    const count = mountCounts.get(mount) ?? 0;
    mountCounts.set(mount, count + 1);
    return <DiskVolume key={`${count}:${mount}`} disk={disk} />;
  });
  const remainingCount = volumes.length - visibleVolumeCount;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive aria-hidden="true" className="size-4" />
          Disk monitoring
        </CardTitle>
        <CardDescription>Mounted volumes can share storage capacity, including on APFS.</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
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
              onClick={() => void refetch()}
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
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <p className="font-medium">{data.length} mounted {data.length === 1 ? "volume" : "volumes"}</p>
              {lastRefresh && (
                <p className="text-xs text-muted-foreground">
                  Last successful refresh{" "}
                  <time dateTime={lastRefresh.toISOString()} title={lastRefresh.toLocaleString()}>
                    {lastRefresh.toLocaleTimeString()}
                  </time>
                </p>
              )}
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
