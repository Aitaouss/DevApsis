import type { ProjectEntry } from "../../services/project.service.ts";

export const PROJECTS_PATH = "/projects";
export const PROJECT_DETAILS_ROUTE = "/projects/:projectId";

export const projectTabs = {
  overview: "Overview",
  technologies: "Technologies",
  git: "Git",
  runtime: "Runtime",
  scripts: "Scripts",
  profiles: "Run profiles",
} as const;

export function projectDetailsPath(id: string) {
  return `${PROJECTS_PATH}/${encodeURIComponent(id)}`;
}

export function projectTab(value: string | null) {
  return value === "technologies" || value === "git" || value === "runtime" || value === "scripts" || value === "profiles" ? value : "overview";
}

export function projectDetailsState(id: string, query: {
  data?: ProjectEntry[];
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
}) {
  const project = query.data?.find((record) => record.id === id);
  if (project) return { status: "ready", project } as const;
  if (query.isPending || query.isFetching) return { status: "loading" } as const;
  if (query.isError) return { status: "error" } as const;
  return { status: "missing" } as const;
}
