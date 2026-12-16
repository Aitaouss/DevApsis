import { ArrowDown, ArrowUp, ChevronsUpDown, ChevronRight, RefreshCw } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";

import { MonitoringTimestamps } from "@/components/system/monitoring-timestamps";
import { useMonitoringClock } from "@/hooks/use-monitoring-clock";
import { isUnsupportedProcessError, monitoringInterval, monitoringRefreshFailed } from "@/lib/monitoring";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useProcessInfo } from "@/hooks/use-process-info";
import { formatBytes } from "@/lib/format-bytes";
import { paginateRows } from "@/lib/pagination";
import type { ProcessInfo } from "@/types/process.types";
import {
  filterAndSortProcesses,
  isDevelopmentProcess,
  processRowKey,
  type ProcessCategory,
  type ProcessSort,
  type ProcessSortKey,
} from "./process-list";

const columns: { label: string; key: ProcessSortKey; width: string; numeric?: boolean }[] = [
  { label: "Process", key: "name", width: "w-[36%]" },
  { label: "PID", key: "pid", width: "w-[13%]", numeric: true },
  { label: "CPU", key: "cpuUsage", width: "w-[14%]", numeric: true },
  { label: "RAM", key: "memoryBytes", width: "w-[18%]", numeric: true },
];

const categories: { label: string; value: ProcessCategory }[] = [
  { label: "All", value: "all" },
  { label: "Development-related", value: "development" },
  { label: "Unclassified", value: "unclassified" },
];

function Unavailable() {
  return <span className="text-muted-foreground" title="Unavailable"><span aria-hidden="true">—</span><span className="sr-only">Unavailable</span></span>;
}

function ProcessDetails({ process }: { process: ProcessInfo }) {
  const started = process.startTime === null ? null : new Date(process.startTime / 1000);
  const runtime = process.runtimeSeconds;
  return (
    <dl className="grid grid-cols-2 gap-3 px-4 py-3 text-sm">
      <div><dt className="text-xs text-muted-foreground">Parent PID</dt><dd>{process.parentPid ?? "Unavailable"}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Start time</dt><dd>{started ? <time dateTime={started.toISOString()}>{started.toLocaleString()}</time> : "Unavailable"}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Runtime</dt><dd>{runtime === null ? "Unavailable" : `${Math.floor(runtime / 3600)}h ${Math.floor(runtime / 60) % 60}m ${runtime % 60}s`}</dd></div>
      <div className="min-w-0"><dt className="text-xs text-muted-foreground">Executable basename</dt><dd className="wrap-anywhere">{process.executableBasename ?? "Unavailable"}</dd></div>
    </dl>
  );
}

export function ProcessesPage() {
  const { data, dataUpdatedAt, error, failureCount, isFetching, isLoadingError, isPending, isRefetchError, refetch } = useProcessInfo();
  const unsupported = isUnsupportedProcessError(error);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<ProcessCategory>("all");
  const [sort, setSort] = useState<ProcessSort>({ key: "cpuUsage", direction: "descending" });
  const [requestedPage, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const rows = useMemo(() => (data?.processes ?? []).map((process) => ({
    process,
    development: isDevelopmentProcess(process.name),
  })), [data?.processes]);
  const developmentCount = useMemo(() => rows.filter((row) => row.development).length, [rows]);
  const matched = useMemo(() => filterAndSortProcesses(rows, search, category, sort), [rows, search, category, sort]);
  const { page, pageCount, visibleRows, first, last } = paginateRows(matched, requestedPage);
  useEffect(() => {
    if (requestedPage > pageCount) setPage(pageCount);
  }, [requestedPage, pageCount]);

  const now = useMonitoringClock();
  const refreshFailed = monitoringRefreshFailed(data !== undefined, isRefetchError, failureCount);
  const revision = data?.sampledAt ?? dataUpdatedAt;
  const refresh = () => void refetch({ cancelRefetch: false });

  function changeSort(key: ProcessSortKey) {
    setSort((current) => ({
      key,
      direction: current.key === key
        ? (current.direction === "ascending" ? "descending" : "ascending")
        : (key === "name" || key === "pid" ? "ascending" : "descending"),
    }));
    setPage(1);
  }

  const counts = [
    { label: "Discovered processes", value: data?.totalCount },
    { label: "Development-related", value: data ? developmentCount : null },
    { label: "Running or runnable", value: data?.runningCount },
  ];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Processes</h1>
          <p className="mt-1 text-sm text-muted-foreground">Inspect local processes visible to your account.</p>
        </div>
        <Button variant="outline" onClick={refresh} disabled={isFetching || unsupported}>
          <RefreshCw aria-hidden="true" /> Refresh
        </Button>
      </header>

      <Card>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-3 gap-3">
            {counts.map(({ label, value }) => (
              <div key={label} className="space-y-1">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">
                  {isPending ? <Skeleton className="h-6 w-14" /> : value ?? <Unavailable />}
                </dd>
              </div>
            ))}
          </dl>
          {data && (
            <MonitoringTimestamps sampledAt={data.sampledAt} receivedAt={dataUpdatedAt} now={now}
              interval={monitoringInterval.processes} failed={refreshFailed} />
          )}

          {unsupported && <p role="status" className="text-sm text-muted-foreground">
            Process discovery is unavailable on this platform.
          </p>}
          {!unsupported && (isLoadingError || refreshFailed) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border px-3 py-2">
              <p role="status" className="text-sm text-destructive">
                {refreshFailed ? "Process refresh failed. Showing the last successful snapshot." : "Failed to retrieve local processes."}
              </p>
              <Button variant="outline" onClick={refresh} disabled={isFetching}>Retry</Button>
            </div>
          )}

          <div className="flex flex-wrap gap-3 border-t pt-4">
            <Input
              type="search"
              aria-label="Search processes by name or PID"
              placeholder="Search by name or PID"
              className="min-w-0 flex-1 basis-48"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            />
            <div role="group" aria-label="Process category" className="flex flex-wrap gap-1">
              {categories.map(({ label, value }) => (
                <Button key={value} variant={category === value ? "secondary" : "ghost"} aria-pressed={category === value}
                  onClick={() => { setCategory(value); setPage(1); }}>
                  {label}
                </Button>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">CPU is per process. 100% equals one logical core. Development-related labels are based on process names.</p>

          {isPending && (
            <div role="status" className="space-y-3">
              <span className="sr-only">Loading processes</span>
              <Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" />
            </div>
          )}

          {data && (
            <>
              <div className="overflow-x-auto rounded-table border">
                <table className="w-full min-w-[460px] table-fixed text-sm" aria-label="Local process snapshot">
                  <thead className="border-b bg-muted/40 text-muted-foreground">
                    <tr>
                      {columns.map(({ label, key, width, numeric }) => {
                        const direction = sort.key === key ? sort.direction : undefined;
                        const SortIcon = direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ChevronsUpDown;
                        return (
                          <th key={key} scope="col" aria-sort={direction} className={`${width} px-1 py-1 ${numeric ? "text-right" : "text-left"}`}>
                            <Button size="sm" variant="ghost" onClick={() => changeSort(key)}>
                              {label}<SortIcon aria-hidden="true" />
                            </Button>
                          </th>
                        );
                      })}
                      <th scope="col" className="px-2 py-2 text-left text-xs font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleRows.map(({ process, development }) => {
                      const key = processRowKey(process, revision);
                      const isExpanded = expanded === key;
                      const name = process.name ?? "Unnamed process";
                      return (
                        <Fragment key={key}>
                          <tr className="hover:bg-muted/40">
                            <td className="px-2 py-2">
                              <button type="button" aria-expanded={isExpanded} title={name}
                                className="flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-control text-left font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                onClick={() => setExpanded(isExpanded ? null : key)}>
                                <ChevronRight aria-hidden="true" className={`size-3 shrink-0 text-muted-foreground ${isExpanded ? "rotate-90" : ""}`} />
                                <span className="truncate">{name}</span>
                              </button>
                              {development && <span className="ml-[18px] text-xs text-muted-foreground">Development-related</span>}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums">{process.pid}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{process.cpuUsage === null ? <Unavailable /> : `${process.cpuUsage.toFixed(1)}%`}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{process.memoryBytes === null ? <Unavailable /> : formatBytes(process.memoryBytes)}</td>
                            <td className="px-2 py-2">
                              {process.status === "running" ? <Badge variant="outline">Running</Badge> : <span className="capitalize text-muted-foreground">{process.status ?? "Unknown"}</span>}
                            </td>
                          </tr>
                          {isExpanded && <tr className="bg-muted/40"><td colSpan={5}><ProcessDetails process={process} /></td></tr>}
                        </Fragment>
                      );
                    })}
                    {visibleRows.length === 0 && (
                      <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                        {data.totalCount === 0 ? "No local processes were reported."
                          : search.trim() ? "No processes match the search in this category."
                          : "No processes match this category."}
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              {matched.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="tabular-nums text-muted-foreground">{first}–{last} of {matched.length}</p>
                  <nav aria-label="Process pages" className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                    <span className="tabular-nums">Page {page} of {pageCount}</span>
                    <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</Button>
                  </nav>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
