import { useId, useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Box,
  ChevronDown,
  CircleCheck,
  FolderCode,
  Layers3,
  MoreHorizontal,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type ProjectEntry,
  type StackEvidence,
  type TechnologyScanReason,
} from "@/services/project.service";

import { ProjectGit } from "./project-git";
import { projectScanState } from "./project-scan-state";
import { projectTechnologiesQuery } from "./project-queries";
import { projectDetailsPath } from "./project-route";

const languageDots = {
  amber: "bg-amber-600 dark:bg-amber-400",
  blue: "bg-blue-600 dark:bg-blue-400",
  sky: "bg-sky-600 dark:bg-sky-400",
  orange: "bg-orange-600 dark:bg-orange-400",
  cyan: "bg-cyan-600 dark:bg-cyan-400",
  red: "bg-red-600 dark:bg-red-400",
  purple: "bg-purple-600 dark:bg-purple-400",
  indigo: "bg-indigo-600 dark:bg-indigo-400",
  violet: "bg-violet-600 dark:bg-violet-400",
  rose: "bg-rose-600 dark:bg-rose-400",
};

const languageDotStyles = new Map([
  ["JavaScript", languageDots.amber],
  ["TypeScript", languageDots.blue],
  ["Python", languageDots.sky],
  ["Rust", languageDots.orange],
  ["Go", languageDots.cyan],
  ["Java", languageDots.red],
  ["Kotlin", languageDots.purple],
  ["C", languageDots.blue],
  ["C++", languageDots.indigo],
  ["C#", languageDots.purple],
  ["PHP", languageDots.violet],
  ["Ruby", languageDots.rose],
  ["Swift", languageDots.orange],
  ["Dart", languageDots.sky],
]);

export const scanReasonLabels: Record<TechnologyScanReason, string> = {
  depthLimit: "Some folders were deeper than eight levels.",
  directoryLimit: "The scan reached its 256-directory limit.",
  entryLimit: "The scan reached its 8,000-entry limit.",
  unreadableEntries: "Some directories or entries could not be read.",
  unsupportedNames: "Some filenames could not be decoded.",
  manifestBudgetLimit: "The scan reached its manifest read budget.",
  manifestTooLarge: "Some manifests exceeded 128 KiB.",
  malformedManifest: "Some manifests could not be parsed.",
  malformedScripts: "Some script declarations were invalid.",
  scriptLimit: "Some scripts exceeded the preview size or command count limit.",
};

const availabilityStyles = {
  available: { label: "Available", dot: "bg-emerald-500" },
  missing: { label: "Missing", dot: "bg-amber-500" },
  inaccessible: { label: "Inaccessible", dot: "bg-destructive" },
};

export function ProjectAvailability({ availability }: { availability: ProjectEntry["availability"] }) {
  const status = availabilityStyles[availability];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${status.dot}`} />
      {status.label}
    </span>
  );
}

export function useProjectTechnologies(project: ProjectEntry, expanded: boolean, enabled = true) {
  const notify = useToast();
  const available = project.availability === "available";
  const scan = useQuery(projectTechnologiesQuery(project, enabled));

  async function refresh() {
    const { data, isError } = await scan.refetch({ cancelRefetch: false });
    if (isError || !data || data.unavailable) {
      notify({
        type: "error",
        title: "Technology refresh unavailable",
        description: `Could not scan “${project.name}”. Check the directory and try again.`,
      });
      return;
    }
    const count =
      data.technologies.length +
      data.frameworks.length +
      data.packageManagers.length;
    const details = data.incompleteReasons
      .map((reason) => scanReasonLabels[reason])
      .join(" ");
    notify({
      type: details ? "warning" : "success",
      title: details ? "Technology scan incomplete" : "Technologies refreshed",
      description: `“${project.name}” has ${count} detected ${count === 1 ? "technology" : "technologies"}${details ? ` in the folders scanned. ${details}` : "."}`,
    });
  }

  return {
    ...projectScanState(available, scan.data, scan, expanded),
    refresh,
    canRefresh: available && !scan.isFetching,
  };
}

export function ProjectRow({
  project,
  busy,
  onRename,
  onRemove,
}: {
  project: ProjectEntry;
  busy: boolean;
  onRename: () => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const technology = useProjectTechnologies(project, expanded);
  const { data, phase, incompleteReasons, showSummaryStatus, canRefresh, refresh } = technology;
  const scanStatus = <ScanStatus phase={phase} reasons={incompleteReasons} />;

  return (
    <li className="grid gap-2.5 py-3">
      <div className="flex items-start gap-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
          <FolderCode aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
              <Link to={projectDetailsPath(project.id)} className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                {project.name}
              </Link>
            </h2>
            <ProjectAvailability availability={project.availability} />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {project.path}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Actions for ${project.name}`}
                />
              }
            >
              <MoreHorizontal aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem
                disabled={!canRefresh}
                onClick={() => void refresh()}
              >
                Refresh technologies
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={busy} onClick={onRename}>
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={busy}
                variant="destructive"
                onClick={onRemove}
              >
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`${expanded ? "Collapse" : "Expand"} technology details for ${project.name}`}
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => setExpanded((open) => !open)}
          >
            <ChevronDown
              aria-hidden="true"
              className={expanded ? "rotate-180" : undefined}
            />
          </Button>
        </div>
      </div>
      {Boolean(data?.technologies.length || showSummaryStatus) && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          aria-label="Technologies"
          role="group"
        >
          <LanguageBadges technologies={data?.technologies} />
          {showSummaryStatus && scanStatus}
        </div>
      )}
      <div
        id={detailsId}
        hidden={!expanded}
        className={expanded ? undefined : "hidden"}
      >
        {expanded && (
          <section
            aria-labelledby={`${detailsId}-title`}
            className="grid gap-3 rounded-md bg-background/40 p-3"
          >
            <h3 id={`${detailsId}-title`} className="text-sm font-medium">
              Technology details
            </h3>
            <TechnologyRows technology={technology} projectName={project.name} />
            <ProjectGit project={project} />
          </section>
        )}
      </div>
    </li>
  );
}

export function LanguageBadges({ technologies }: {
  technologies: NonNullable<ReturnType<typeof useProjectTechnologies>["data"]>["technologies"] | undefined;
}) {
  return (
    <>
      {technologies?.map(({ name, confidence }) => (
        <Badge
          key={name}
          variant="secondary"
          className="opacity-80 h-6 rounded-md bg-secondary px-2 py-0.5 text-xs font-normal text-secondary-foreground"
        >
          <span
            aria-hidden="true"
            className={`size-[7px] shrink-0 rounded-full ${languageDotStyles.get(name) ?? "bg-muted-foreground"}`}
          />
          {confidence === "possible" ? `Possible ${name}` : name}
        </Badge>
      ))}
    </>
  );
}

export function TechnologyRows({ technology, projectName }: {
  technology: ReturnType<typeof useProjectTechnologies>;
  projectName: string;
}) {
  const { data, phase, incompleteReasons, canRefresh, refresh } = technology;
  return (
    <>
      <dl className="grid gap-2">
        <StackRow label="Frameworks" icon={Layers3} evidence={data?.frameworks ?? []} />
        <StackRow label="Package managers" icon={Box} evidence={data?.packageManagers ?? []} />
      </dl>
      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <ScanStatus phase={phase} reasons={incompleteReasons} />
        <Button type="button" size="icon-sm" variant="ghost" disabled={!canRefresh}
          aria-label={`Refresh technologies for ${projectName}`} onClick={() => void refresh()}>
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
    </>
  );
}

const phaseLabels = {
  complete: "Technology scan complete",
  incomplete: "Scan incomplete",
  scanning: "Scanning technologies…",
  stale: "Refresh failed · showing last scan",
  unavailable: "Technology detection unavailable",
  unknown: "Unknown technologies",
};

function ScanStatus({
  phase,
  reasons,
}: {
  phase: keyof typeof phaseLabels;
  reasons: TechnologyScanReason[];
}) {
  return (
    <span
      role="status"
      className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
    >
      {phase === "complete" && (
        <CircleCheck aria-hidden="true" className="size-3.5 text-emerald-500" />
      )}
      {phase !== "incomplete" && phaseLabels[phase]}
      {reasons.length > 0 && (
        <Tooltip>
          <TooltipTrigger
            type="button"
            className="cursor-help rounded-sm underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
          >
            {phase === "scanning" || phase === "stale"
              ? "Last scan incomplete"
              : "Scan incomplete"}
          </TooltipTrigger>
          <TooltipContent>
            <ul className="space-y-1">
              {reasons.map((reason) => (
                <li key={reason}>{scanReasonLabels[reason]}</li>
              ))}
            </ul>
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}

function StackRow({
  label,
  icon: Icon,
  evidence,
}: {
  label: string;
  icon: typeof Layers3;
  evidence: StackEvidence[];
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
      <dt className="inline-flex items-center gap-2 text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5" />
        {label}
      </dt>
      <dd className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
        {!evidence.length && <span className="text-muted-foreground">—</span>}
        {evidence.map(({ name, confidence }, index) => (
          <span key={name} className="inline-flex items-baseline gap-1.5">
            {index > 0 && (
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
            )}
            {confidence === "conflicting" ? (
              <Tooltip>
                <TooltipTrigger
                  type="button"
                  className="cursor-help rounded-sm underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {name}{" "}
                  <span className="text-muted-foreground">(conflict)</span>
                </TooltipTrigger>
                <TooltipContent>
                  Competing package manager declarations or lockfiles were found
                  in the same directory.
                </TooltipContent>
              </Tooltip>
            ) : confidence === "possible" ? (
              `Possible ${name}`
            ) : (
              name
            )}
          </span>
        ))}
      </dd>
    </div>
  );
}
