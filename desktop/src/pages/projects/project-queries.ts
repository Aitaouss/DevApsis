import { queryOptions } from "@tanstack/react-query";
import { projectService, type ProjectEntry } from "../../services/project.service.ts";

const registryKey = ["projects"] as const;

export const projectsQuery = queryOptions({
  queryKey: registryKey,
  queryFn: async ({ client }) => {
    const projects = await projectService.list();
    const previous = client.getQueryData<ProjectEntry[]>(registryKey) ?? [];
    const current = new Map(projects.map((project) => [project.id, project]));
    for (const project of previous) {
      const next = current.get(project.id);
      if (next?.path === project.path && next.availability === project.availability) continue;
      for (const key of [projectTechnologiesKey, projectGitKey, projectRuntimeKey]) {
        const queryKey = key(project.id);
        if (next) {
          // Mark old evidence stale without inspecting a directory that just became unavailable.
          void client.invalidateQueries({ queryKey, exact: true, refetchType: "none" });
        } else {
          client.removeQueries({ queryKey, exact: true });
        }
      }
    }
    return projects;
  },
  staleTime: 0,
  networkMode: "always",
  retry: false,
});

export function projectDetailsRegistryQuery(id: string) {
  return queryOptions({
    ...projectsQuery,
    refetchOnMount: (cached) => !cached.state.data?.some((project) => project.id === id),
  });
}

export const projectTechnologiesKey = (id: string) => ["project-technologies", id] as const;
export const projectRuntimeKey = (id: string) => ["project-runtime", id] as const;
export const projectGitKey = (id: string) => ["project-git", id] as const;

const inspectionCache = {
  networkMode: "always",
  staleTime: Infinity,
  // Keep inactive inspection snapshots for quick navigation, then release their memory.
  gcTime: 15 * 60 * 1000,
  retry: false,
  retryOnMount: false,
} as const;

export function projectTechnologiesQuery(project: ProjectEntry, enabled = true) {
  return queryOptions({
    ...inspectionCache,
    queryKey: projectTechnologiesKey(project.id),
    queryFn: ({ signal }) => projectService.detectTechnologies(project.id, signal),
    enabled: enabled && project.availability === "available",
  });
}

export function projectGitQuery(project: ProjectEntry, enabled = true) {
  return queryOptions({
    ...inspectionCache,
    queryKey: projectGitKey(project.id),
    queryFn: () => projectService.inspectGit(project.id),
    enabled: enabled && project.availability === "available",
  });
}

export function projectRuntimeQuery(project: ProjectEntry) {
  return queryOptions({
    ...inspectionCache,
    queryKey: projectRuntimeKey(project.id),
    queryFn: () => projectService.inspectRuntime(project.id),
    enabled: project.availability === "available",
  });
}
