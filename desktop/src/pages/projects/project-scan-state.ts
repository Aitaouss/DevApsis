import type { TechnologyDetection } from "../../services/project.service.ts";

export function projectScanState(
  available: boolean,
  data: TechnologyDetection | undefined,
  { isError, isFetching }: { isError: boolean; isFetching: boolean },
  expanded: boolean,
) {
  const usable = available && data && !data.unavailable ? data : undefined;
  const stale = Boolean(usable && isError);
  const count = usable
    ? usable.technologies.length + usable.frameworks.length + usable.packageManagers.length
    : 0;
  const incompleteReasons = usable?.incompleteReasons ?? [];
  const phase: "complete" | "incomplete" | "scanning" | "stale" | "unavailable" | "unknown" =
    !available ? "unavailable"
      : isFetching ? "scanning"
      : isError ? (stale ? "stale" : "unavailable")
      : !usable ? "unavailable"
      : incompleteReasons.length ? "incomplete"
      : count ? "complete" : "unknown";

  return {
    data: usable,
    phase,
    incompleteReasons,
    showSummaryStatus: !expanded && (phase !== "complete" || incompleteReasons.length > 0),
  };
}
