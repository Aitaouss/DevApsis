import { ArrowDown, ArrowUp, ChevronsUpDown, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { MonitoringTimestamps } from "@/components/system/monitoring-timestamps";
import { useMonitoringClock } from "@/hooks/use-monitoring-clock";
import { monitoringInterval, monitoringRefreshFailed } from "@/lib/monitoring";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { usePortInfo } from "@/hooks/use-port-info";
import { paginateRows } from "@/lib/pagination";
import type { BindingScope } from "@/types/port.types";
import {
  filterAndSortPorts,
  type PortSort,
  type PortSortKey,
  type ProtocolFilter,
  type ScopeFilter,
} from "./port-list";

const scopeLabels: Record<BindingScope, string> = {
  loopback: "Loopback",
  wildcard: "Wildcard",
  specific: "Specific address",
  unknown: "Unknown",
};

const selectStyle = "h-8 rounded-lg border border-input bg-background px-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const columns: { label: string; key?: PortSortKey; width: string }[] = [
  { label: "Port", key: "localPort", width: "w-[12%]" },
  { label: "Protocol", width: "w-[14%]" },
  { label: "Local address", width: "w-[24%]" },
  { label: "Process", key: "ownerName", width: "w-[22%]" },
  { label: "PID", key: "ownerPid", width: "w-[11%]" },
  { label: "Scope", width: "w-[17%]" },
];

export function PortsPage() {
  const { data, dataUpdatedAt, failureCount, isFetching, isLoadingError, isPending, isRefetchError, refetch } = usePortInfo();
  const [search, setSearch] = useState("");
  const [protocol, setProtocol] = useState<ProtocolFilter>("all");
  const [scope, setScope] = useState<ScopeFilter>("all");
  const [sort, setSort] = useState<PortSort>({ key: "localPort", direction: "ascending" });
  const [requestedPage, setPage] = useState(1);

  const snapshot = data?.availability === "available" ? data : undefined;
  const unsupported = data?.availability === "unsupported";
  const endpoints = snapshot?.endpoints;
  const matches = useMemo(() => filterAndSortPorts(endpoints ?? [], search, protocol, scope, sort), [endpoints, search, protocol, scope, sort]);
  const { page, pageCount, visibleRows, first, last } = paginateRows(matches, requestedPage);

  useEffect(() => {
    if (requestedPage > pageCount) setPage(pageCount);
  }, [requestedPage, pageCount]);

  const now = useMonitoringClock();
  const refreshFailed = monitoringRefreshFailed(snapshot !== undefined, isRefetchError, failureCount);
  const coverage = snapshot?.coverage;
  const refresh = () => void refetch({ cancelRefetch: false });
  const counts = [
    { label: "TCP listeners", value: snapshot?.tcpListenerCount },
    { label: "UDP bound endpoints", value: snapshot?.udpBoundCount },
    { label: "Non-loopback bindings", value: snapshot?.nonLoopbackCount },
  ];

  function changeSort(key: PortSortKey) {
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === "ascending" ? "descending" : "ascending",
    }));
    setPage(1);
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Ports</h1>
          <p className="mt-1 text-sm text-muted-foreground">Inspect visible local TCP listeners and UDP bindings.</p>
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
                  {isPending ? <Skeleton className="h-6 w-14" /> : value ?? <span aria-label="Unavailable">—</span>}
                </dd>
              </div>
            ))}
          </dl>
          {snapshot && (
            <MonitoringTimestamps sampledAt={snapshot.sampledAt} receivedAt={dataUpdatedAt} now={now}
              interval={monitoringInterval.ports} failed={refreshFailed} />
          )}

          {(isLoadingError || refreshFailed) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
              <p role="status" className="text-sm text-destructive">
                {refreshFailed ? "Port refresh failed. Showing the last successful snapshot." : "Could not discover local endpoints."}
              </p>
              <Button variant="outline" onClick={refresh} disabled={isFetching}>Retry</Button>
            </div>
          )}

          {unsupported && <p role="status" className="rounded-lg border px-3 py-2 text-sm">Port discovery is unavailable on this platform.</p>}

          {coverage && (
            <div className="space-y-1 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <p><span className="font-medium text-foreground">{coverage.partial ? "Partial visibility." : "Local snapshot."}</span>{" "}
                {snapshot.totalCount} returned endpoints across {coverage.inspectedProcesses} inspected processes.
                {coverage.inaccessibleProcesses > 0 && ` Access denied for ${coverage.inaccessibleProcesses} processes.`}
              </p>
              {(coverage.skippedProcesses > 0 || coverage.skippedSocketRecords > 0 || coverage.unverifiedOwnerProcesses > 0) && (
                <p>
                  {coverage.skippedProcesses} incomplete process scans · {coverage.skippedSocketRecords} unreadable socket records · {coverage.unverifiedOwnerProcesses} unverified process owners
                </p>
              )}
            </div>
          )}

          {isPending && (
            <div role="status" className="space-y-3">
              <span className="sr-only">Loading local endpoints</span>
              <Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" />
            </div>
          )}

          {snapshot && (
            <>
              <div className="flex flex-wrap items-end gap-3 border-t pt-4">
                <label className="min-w-0 flex-1 basis-44 space-y-1 text-xs text-muted-foreground">
                  <span className="block">Search endpoints</span>
                  <Input type="search" placeholder="Port, PID, process or address"
                    value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span className="block">Protocol</span>
                  <select className={selectStyle} value={protocol}
                    onChange={(event) => { setProtocol(event.target.value as ProtocolFilter); setPage(1); }}>
                    <option value="all">All protocols</option>
                    <option value="tcp">TCP listeners</option>
                    <option value="udp">UDP bindings</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span className="block">Binding scope</span>
                  <select className={selectStyle} value={scope}
                    onChange={(event) => { setScope(event.target.value as ScopeFilter); setPage(1); }}>
                    <option value="all">All scopes</option>
                    {Object.entries(scopeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </div>

              <p className="text-xs text-muted-foreground">Non-loopback includes wildcard and specific-address bindings. Reachability depends on network and firewall settings.</p>

              <div className="overflow-x-auto rounded-lg border">
                <table aria-label="Local network endpoints" className="w-full min-w-[520px] table-fixed text-sm">
                  <thead className="border-b bg-muted/40 text-muted-foreground">
                    <tr>
                      {columns.map(({ label, key, width }) => {
                        const direction = key && sort.key === key ? sort.direction : undefined;
                        const Icon = direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ChevronsUpDown;
                        return (
                          <th key={label} scope="col" aria-sort={direction} className={`${width} px-2 py-2 text-left text-xs font-medium`}>
                            {key ? <Button size="sm" variant="ghost" className="-ml-1 px-1" onClick={() => changeSort(key)}>
                              {label}<Icon aria-hidden="true" />
                            </Button> : label}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleRows.map((endpoint) => (
                      <tr key={endpoint.id} className="align-top hover:bg-muted/40">
                        <td className="px-2 py-2 font-medium tabular-nums">{endpoint.localPort}</td>
                        <td className="px-2 py-2">
                          <Badge variant="outline">{endpoint.protocol.toUpperCase()}</Badge>
                          <p className="mt-0.5 text-xs capitalize text-muted-foreground">{endpoint.socketState}</p>
                        </td>
                        <td className="px-2 py-2">
                          <span className="font-mono text-xs wrap-anywhere">{endpoint.localAddress ?? "Unavailable"}</span>
                          <p className="text-xs text-muted-foreground">{endpoint.addressFamily === "ipv4" ? "IPv4" : "IPv6"}</p>
                        </td>
                        <td className="px-2 py-2 wrap-anywhere">{endpoint.ownerName ?? <span className="text-muted-foreground">Unknown</span>}</td>
                        <td className="px-2 py-2 tabular-nums">{endpoint.ownerPid ?? <span aria-label="Unknown PID">—</span>}</td>
                        <td className="px-2 py-2 text-xs wrap-anywhere">{scopeLabels[endpoint.bindingScope]}</td>
                      </tr>
                    ))}
                    {visibleRows.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        {snapshot.totalCount === 0 ? "No local endpoints were visible in this snapshot."
                          : search.trim() ? "No endpoints match this search and filters."
                            : "No endpoints match the selected filters."}
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {matches.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="tabular-nums text-muted-foreground">{first}–{last} of {matches.length}</p>
                  <nav aria-label="Endpoint pages" className="flex items-center gap-2">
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
