import { queryOptions } from "@tanstack/react-query";
import { projectService, type ProjectEntry } from "../../services/project.service.ts";

export const projectsQuery = queryOptions({
  queryKey: ["projects"] as const,
  queryFn: projectService.list,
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
  gcTime: Infinity,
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
