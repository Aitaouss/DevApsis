import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { projectService, type ProjectEntry, type TechnologyScanReason } from "@/services/project.service";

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

const scanReasonLabels: Record<TechnologyScanReason, string> = {
  depthLimit: "Some folders were deeper than eight levels.",
  directoryLimit: "The scan reached its 256-directory limit.",
  entryLimit: "The scan reached its 8,000-entry limit.",
  unreadableEntries: "Some directories or entries could not be read.",
  unsupportedNames: "Some filenames could not be decoded.",
};

export const projectTechnologiesKey = (id: string) =>
  ["project-technologies", id] as const;

export function ProjectTechnologies({ project }: { project: ProjectEntry }) {
  const notify = useToast();
  const available = project.availability === "available";
  const scan = useQuery({
    queryKey: projectTechnologiesKey(project.id),
    queryFn: ({ signal }) =>
      projectService.detectTechnologies(project.id, signal),
    enabled: available,
    networkMode: "always",
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    retryOnMount: false,
  });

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
    const count = data.technologies.length;
    const details = data.incompleteReasons.map((reason) => scanReasonLabels[reason]).join(" ");
    notify({
      type: details ? "warning" : "success",
      title: details
        ? "Technology scan incomplete"
        : "Technologies refreshed",
      description: `“${project.name}” has ${count} detected ${count === 1 ? "technology" : "technologies"}${details ? ` in the folders scanned. ${details}` : "."}`,
    });
  }

  const reasons = scan.data?.incompleteReasons ?? [];
  const showReasonTooltip = available && !scan.data?.unavailable && !scan.isFetching && !scan.isError && reasons.length > 0;
  const message =
    !available || scan.data?.unavailable
      ? "Technology detection unavailable"
      : scan.isError
        ? scan.data
          ? "Refresh failed · showing last scan"
          : "Technology detection unavailable"
        : scan.isFetching
          ? "Scanning technologies…"
          : !scan.data?.technologies.length
            ? reasons.length
              ? "Unknown technologies · scan incomplete"
              : "Unknown technologies"
            : reasons.length
              ? "Scan incomplete"
              : null;

  const technologies = available ? scan.data?.technologies : undefined;

  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-1.5"
      aria-label="Technologies"
      role="group"
    >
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
      {message && (
        <span role="status" className="text-xs text-muted-foreground">
          {showReasonTooltip ? (
            <Tooltip>
              <TooltipTrigger
                type="button"
                className="cursor-help rounded-sm underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
              >
                {message}
              </TooltipTrigger>
              <TooltipContent>
                <ul className="space-y-1">
                  {reasons.map((reason) => <li key={reason}>{scanReasonLabels[reason]}</li>)}
                </ul>
              </TooltipContent>
            </Tooltip>
          ) : message}
        </span>
      )}
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={!available || scan.isFetching}
        aria-label={`Refresh technologies for ${project.name}`}
        title="Refresh technologies"
        onClick={() => void refresh()}
      >
        <RefreshCw aria-hidden="true" />
      </Button>
    </div>
  );
}
