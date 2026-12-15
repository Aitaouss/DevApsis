import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileDiff, GitBranch, GitCommitHorizontal, GitPullRequest, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { ProjectEntry, ProjectGitInspection } from "@/services/project.service";

import { projectGitQuery } from "./project-queries";

const inspectionMessages = {
  notRepository: "No Git repository at this project root.",
  unavailable: "Git inspection unavailable.",
  failed: "Git inspection failed.",
  timedOut: "Git inspection timed out.",
};

function resultMessage(data: ProjectGitInspection | undefined) {
  return data && data.state !== "repository"
    ? inspectionMessages[data.state]
    : "Git inspection failed.";
}

export function useProjectGit(project: ProjectEntry, enabled = true) {
  const notify = useToast();
  const available = project.availability === "available";
  const scan = useQuery(projectGitQuery(project, enabled));
  const repository = available && scan.data?.state === "repository" ? scan.data.repository : undefined;

  async function refresh() {
    const result = await scan.refetch({ cancelRefetch: false });
    if (result.isSuccess && result.data.state === "repository") {
      notify({ type: "success", title: "Git repository refreshed", description: `Updated Git status for “${project.name}”.` });
    } else if (result.isSuccess && result.data.state === "notRepository") {
      notify({ type: "info", title: "No Git repository", description: `No Git repository was found at the root of “${project.name}”.` });
    } else {
      notify({ type: "error", title: "Git refresh unavailable", description: `“${project.name}”. ${resultMessage(result.data)}` });
    }
  }

  const message = !available ? inspectionMessages.unavailable
    : scan.isFetching ? "Inspecting Git repository…"
    : scan.isError && repository ? "Refresh failed · showing last inspection"
    : !repository || scan.isError ? resultMessage(scan.data) : null;
  return { repository, message, canRefresh: available && !scan.isFetching, refresh };
}

export function gitHeadLabel(head: NonNullable<ReturnType<typeof useProjectGit>["repository"]>["head"]) {
  return head.state === "detached" ? "Detached HEAD"
    : head.state === "unborn" ? `${head.name} · No commits` : head.name;
}

export function ProjectGit({ project }: { project: ProjectEntry }) {
  const git = useProjectGit(project);
  return <GitDetails git={git} projectName={project.name} compact />;
}

export function GitDetails({ git, projectName, compact = false }: {
  git: ReturnType<typeof useProjectGit>;
  projectName: string;
  compact?: boolean;
}) {
  const { repository, message, canRefresh, refresh } = git;
  const Heading = compact ? "h3" : "h2";
  return (
    <section className={compact ? "grid gap-3 border-t border-border pt-3" : "grid gap-3"} aria-label="Git repository">
      <div className="flex items-center justify-between gap-2">
        <Heading className="text-sm font-medium">Git repository</Heading>
        <Button type="button" size="icon-sm" variant="ghost" disabled={!canRefresh}
          aria-label={`Refresh Git status for ${projectName}`} onClick={() => void refresh()}>
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
      {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
      {repository && (
        <>
          <dl className="grid gap-2">
            <GitRow icon={GitBranch} label="Current branch">
              {gitHeadLabel(repository.head)}
            </GitRow>
            <GitRow icon={GitPullRequest} label="Upstream">
              {repository.upstream
                ? <span aria-label={`${repository.upstream.ahead} ahead, ${repository.upstream.behind} behind`}>
                    ↑ {repository.upstream.ahead} ↓ {repository.upstream.behind}
                  </span>
                : <span className="text-muted-foreground">No local upstream</span>}
            </GitRow>
            <GitRow icon={FileDiff} label="Working tree">
              <WorkingTree counts={repository.workingTree} />
            </GitRow>
          </dl>
          {repository.latestCommit && (
            <div className="flex items-start gap-2 border-t border-border pt-3 text-sm">
              <GitCommitHorizontal aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="[overflow-wrap:anywhere]">{repository.latestCommit.subject || "Latest commit"}</p>
                <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  <code className="[overflow-wrap:anywhere]" title={repository.latestCommit.hash}>{compact ? repository.latestCommit.hash.slice(0, 7) : repository.latestCommit.hash}</code>
                  <CommitTime timestamp={repository.latestCommit.timestamp} />
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function GitRow({ icon: Icon, label, children }: { icon: typeof GitBranch; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
      <dt className="inline-flex items-center gap-2 text-muted-foreground"><Icon aria-hidden="true" className="size-3.5" />{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function WorkingTree({ counts }: { counts: { staged: number; modified: number; untracked: number } }) {
  const changes = (["staged", "modified", "untracked"] as const)
    .filter((kind) => counts[kind] > 0)
    .map((kind) => `${counts[kind]} ${kind}`);
  return changes.length
    ? <span className="text-amber-700 dark:text-amber-400">{changes.join(" · ")}</span>
    : <span className="text-emerald-700 dark:text-emerald-400">Clean</span>;
}

function CommitTime({ timestamp }: { timestamp: number }) {
  const date = new Date(timestamp * 1000);
  return Number.isFinite(date.getTime()) ? <time dateTime={date.toISOString()}>{date.toLocaleString()}</time> : null;
}
