import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Box,
  Lightbulb,
  RefreshCw,
  ShieldCheck,
  SquareTerminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { ProjectEntry } from "@/services/project.service";
import { projectTechnologiesQuery } from "./project-queries";
import { scanReasonLabels } from "./project-technologies";

export function ProjectScripts({ project }: { project: ProjectEntry }) {
  const [search, setSearch] = useState("");
  const notify = useToast();
  const query = useQuery(projectTechnologiesQuery(project));
  const available = project.availability === "available";
  const data = available && !query.data?.unavailable ? query.data : undefined;
  const groups = data?.commandGroups ?? [];
  const declared = groups.reduce(
    (count, group) => count + group.scripts.length,
    0,
  );
  const suggested = groups.reduce(
    (count, group) => count + group.suggestions.length,
    0,
  );
  const term = search.trim().toLowerCase();
  const visible = groups
    .map((group) => {
      const matches = (...fields: (string | null)[]) =>
        [group.package, group.directory, ...fields].some((field) =>
          field?.toLowerCase().includes(term),
        );
      return {
        ...group,
        scripts: group.scripts.filter((script) =>
          matches(script.name, script.command, ...group.nodeManagers),
        ),
        suggestions: group.suggestions.filter((item) =>
          matches(item.command, item.manager),
        ),
      };
    })
    .filter((group) => group.scripts.length || group.suggestions.length);
  const notes = data?.incompleteReasons
    .map((reason) => scanReasonLabels[reason])
    .join(" ");

  async function refresh() {
    const result = await query.refetch({ cancelRefetch: false });
    if (!result.isSuccess || result.data.unavailable) {
      notify({
        type: "error",
        title: "Scripts unavailable",
        description: `Could not inspect “${project.name}”. Check the directory and try again.`,
      });
      return;
    }
    const count = result.data.commandGroups.reduce(
      (total, group) => total + group.scripts.length + group.suggestions.length,
      0,
    );
    const partial = result.data.incompleteReasons.length > 0;
    notify({
      type: partial ? "warning" : "success",
      title: partial ? "Script scan incomplete" : "Scripts refreshed",
      description:
        `Found ${count} commands in “${project.name}”. ${result.data.incompleteReasons.map((reason) => scanReasonLabels[reason]).join(" ")}`.trim(),
    });
  }

  return (
    <section
      aria-labelledby="project-scripts-title"
      className="grid min-w-0 gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 id="project-scripts-title" className="text-base font-medium">
            Project scripts
          </h2>
          <p className="text-sm text-muted-foreground">
            Declared scripts and conventional development commands.
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh project scripts"
          disabled={!available || query.isFetching}
          onClick={() => void refresh()}
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        {[
          ["Declared scripts", declared],
          ["Suggested commands", suggested],
        ].map(([label, count]) => (
          <Card key={label} size="sm">
            <CardContent>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums">
                {data ? count : "—"}
              </dd>
            </CardContent>
          </Card>
        ))}
      </dl>
      {available && query.isFetching && (
        <p role="status" className="text-sm text-muted-foreground">
          Scanning project scripts…
        </p>
      )}
      {(!available || query.data?.unavailable) && (
        <p role="status" className="text-sm text-muted-foreground">
          The project directory is unavailable for script inspection.
        </p>
      )}
      {query.isError && available && (
        <p role="alert" className="text-sm text-destructive">
          {data
            ? "Refresh failed. Showing the previous scan."
            : "Script inspection failed. Use Refresh project scripts to retry."}
        </p>
      )}
      {notes && (
        <p className="text-sm text-muted-foreground">
          Scan incomplete. {notes}
        </p>
      )}
      {!!(declared + suggested) && (
        <Input
          type="search"
          aria-label="Search project scripts"
          placeholder="Search scripts…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {data && !visible.length && (
        <p className="text-sm text-muted-foreground">
          {declared + suggested
            ? "No commands match your search."
            : "No commands found in the folders scanned."}
        </p>
      )}
      {visible
        .filter((group) => group.scripts.length)
        .map((group) => (
          <Card key={group.directory} size="sm">
            <CardContent>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="flex min-w-0 items-center gap-2 text-sm font-medium [overflow-wrap:anywhere]">
                  <Box aria-hidden="true" className="size-4 shrink-0" />{" "}
                  {group.package ?? group.directory}
                </h3>
                <Badge variant="secondary" className="whitespace-normal">
                  {group.nodeManagers.join(" · ") || "Manager unknown"}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {group.directory === "."
                  ? "package.json · Project root"
                  : `${group.directory}/package.json`}
              </p>
              {group.nodeManagers.length > 1 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Conflicting package manager evidence. No manager was selected.
                </p>
              )}
              <ul className="mt-2 divide-y divide-border border-t border-border">
                {group.scripts.map((script) => (
                  <li key={script.name} className="flex items-start gap-2 py-2">
                    <SquareTerminal
                      aria-hidden="true"
                      className="size-4 shrink-0 self-center text-muted-foreground"
                    />
                    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <p className="text-xs font-medium">{script.name}</p>
                      <code
                        className="block whitespace-pre-wrap text-xs text-muted-foreground"
                        dir="ltr"
                      >
                        {script.command}
                      </code>
                    </div>
                    <Badge variant="secondary">Declared</Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      {visible.some((group) => group.suggestions.length) && (
        <Card size="sm">
          <CardContent>
            <h3 className="flex items-center gap-2 text-sm font-medium">
              <Lightbulb aria-hidden="true" className="size-4" /> Suggested
              commands
            </h3>
            <ul className="mt-2 divide-y divide-border border-t border-border">
              {visible.flatMap((group) =>
                group.suggestions.map((item) => (
                  <li
                    key={JSON.stringify([group.directory, item.command])}
                    className="flex items-start gap-2 py-2"
                  >
                    <SquareTerminal
                      aria-hidden="true"
                      className="size-4 shrink-0 self-center text-muted-foreground"
                    />
                    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <code className="text-xs">{item.command}</code>
                      <p className="text-xs text-muted-foreground">
                        {group.directory === "."
                          ? "Project root"
                          : group.directory}{" "}
                        · {item.manager}
                      </p>
                    </div>
                    <Badge variant="secondary">Suggested</Badge>
                  </li>
                )),
              )}
            </ul>
          </CardContent>
        </Card>
      )}
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck aria-hidden="true" className="size-4 text-primary" />{" "}
        Read-only inspection. No commands executed.
      </p>
    </section>
  );
}
