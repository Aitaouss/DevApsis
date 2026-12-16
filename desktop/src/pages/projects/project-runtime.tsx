import { useQuery } from "@tanstack/react-query";
import { Activity, Network, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { formatBytes } from "@/lib/format-bytes";
import type { ProjectEntry } from "@/services/project.service";
import type { ProjectRuntimeSnapshot } from "@/types/project-runtime.types";
import { projectRuntimeQuery } from "./project-queries";

function coverageNotes(data: ProjectRuntimeSnapshot) {
  const { coverage } = data;
  return [
    coverage.unreadableProcesses > 0 && `Working-directory or identity metadata was unavailable for ${coverage.unreadableProcesses} processes.`,
    coverage.changedProcesses > 0 && `${coverage.changedProcesses} processes changed or could no longer be verified during inspection.`,
    coverage.processLimitReached && "The process inspection limit was reached.",
    coverage.endpointLimitReached && "The endpoint display limit was reached.",
    coverage.socketCoveragePartial && "Some socket records could not be inspected.",
  ].filter(Boolean);
}

export function ProjectRuntime({ project }: { project: ProjectEntry }) {
  const notify = useToast();
  const query = useQuery(projectRuntimeQuery(project));
  const available = project.availability === "available";
  const snapshot = available ? query.data : undefined;
  const processes = snapshot?.processesAvailable ? snapshot.processes : undefined;
  const endpoints = snapshot?.endpointsAvailable ? snapshot.endpoints : undefined;
  const notes = snapshot ? coverageNotes(snapshot) : [];

  async function refresh() {
    const result = await query.refetch({ cancelRefetch: false });
    if (!result.isSuccess || !result.data.processesAvailable) {
      notify({ type: "error", title: "Runtime inspection unavailable", description: `Could not verify running processes for “${project.name}”.` });
      return;
    }
    const data = result.data;
    const partial = coverageNotes(data).length > 0 || !data.endpointsAvailable;
    const endpointSummary = data.endpointsAvailable ? `${data.endpoints.length} endpoints` : "Endpoint inspection unavailable";
    notify({
      type: partial ? "warning" : "success",
      title: partial ? "Runtime inspection partial" : "Runtime refreshed",
      description: `“${project.name}”. ${data.processes.length} matching processes. ${endpointSummary}.`,
    });
  }

  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-2 gap-2">
        <Card size="sm">
          <CardContent className="grid gap-1.5">
            <dt className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              Associated processes <Activity aria-hidden="true" className="size-3.5 shrink-0" />
            </dt>
            <dd className="text-lg font-semibold tabular-nums">{processes?.length ?? "—"}</dd>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent className="grid gap-1.5">
            <dt className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              Associated endpoints <Network aria-hidden="true" className="size-3.5 shrink-0" />
            </dt>
            <dd className="text-lg font-semibold tabular-nums">{endpoints?.length ?? "—"}</dd>
          </CardContent>
        </Card>
      </dl>

      <Card>
        <CardContent className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Associated processes</h2>
            <Button type="button" variant="ghost" size="icon-sm" disabled={!available || query.isFetching}
              aria-label="Refresh project runtime" onClick={() => void refresh()}>
              <RefreshCw aria-hidden="true" />
            </Button>
          </div>

          {!available ? <p role="status" className="text-sm text-muted-foreground">Project directory unavailable.</p>
            : query.isFetching ? <p role="status" className="text-sm text-muted-foreground">Inspecting local processes and endpoints…</p>
            : query.isError ? <p role="status" className="text-sm text-muted-foreground">
                {snapshot ? "Refresh failed · showing the last inspection." : "Runtime inspection failed."}
              </p>
            : !processes ? <p role="status" className="text-sm text-muted-foreground">Process inspection unavailable.</p>
            : processes.length === 0 ? <p className="text-sm text-muted-foreground">No associated processes were verified.</p> : null}
          {Boolean(processes?.length) && (
            <div className="max-h-80 overflow-auto rounded-table">
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-medium">Process</th>
                    <th scope="col" className="px-2 py-2 font-medium">PID</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">CPU</th>
                    <th scope="col" className="py-2 pl-2 text-right font-medium">RAM</th>
                  </tr>
                </thead>
                <tbody>
                  {processes?.map((process) => (
                    <tr key={`${process.pid}:${process.startTime}`} className="border-t border-border">
                      <td className="py-2 pr-3 [overflow-wrap:anywhere]">{process.name ?? "Unknown"}</td>
                      <td className="px-2 py-2 tabular-nums">{process.pid}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{process.cpuUsage === null ? "—" : `${process.cpuUsage.toFixed(1)}%`}</td>
                      <td className="py-2 pl-2 text-right whitespace-nowrap tabular-nums">{process.memoryBytes === null ? "—" : formatBytes(process.memoryBytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {notes.length > 0 && (
            <div role="status" className="grid gap-1 text-xs text-muted-foreground">
              <p className="font-medium text-amber-700 dark:text-amber-400">Partial coverage</p>
              <ul className="list-disc pl-4">{notes.map((note) => <li key={String(note)}>{note}</li>)}</ul>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="grid gap-3">
          <h2 className="text-sm font-semibold">Listening and bound endpoints</h2>
          {endpoints?.length ? (
            <ul className="max-h-80 divide-y divide-border overflow-auto">
              {endpoints.map((endpoint) => (
                <li key={endpoint.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                      <Network aria-hidden="true" className="size-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium tabular-nums">{endpoint.localPort}</p>
                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {endpoint.localAddress ?? "Address unavailable"} · {endpoint.protocol.toUpperCase()} · {endpoint.ownerName ?? `PID ${endpoint.ownerPid}`}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
                    {endpoint.socketState === "listening" ? "Listening" : "Bound"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {endpoints ? "No endpoints were verified for associated processes."
                : query.isFetching ? "Inspecting endpoints…" : "Endpoint inspection unavailable."}
            </p>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">Associated using local working directories · Read-only</p>
    </div>
  );
}
