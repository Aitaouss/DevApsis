import { invoke } from "@tauri-apps/api/core";

export interface ProjectEntry {
  id: string;
  name: string;
  path: string;
  registeredAt: number;
  availability: "available" | "missing" | "inaccessible";
}

export interface ProjectSelection {
  path: string;
  defaultName: string;
}

export interface DiscoveredProject {
  path: string;
  name: string;
  markers: string[];
  alreadyRegistered: boolean;
}

export interface ProjectScan {
  candidates: DiscoveredProject[];
  truncated: boolean;
  skipped: number;
}

export interface ProjectRegistrationResult {
  path: string;
  error: string | null;
}

export const projectService = {
  discover: (includeNested: boolean) =>
    invoke<ProjectScan | null>("discover_projects", { includeNested }),
  registerDiscovered: (paths: string[]) =>
    invoke<ProjectRegistrationResult[]>("register_discovered_projects", { paths }),
  list: () => invoke<ProjectEntry[]>("list_projects"),
  pick: () => invoke<ProjectSelection | null>("pick_project_directory"),
  register: (path: string, name: string) =>
    invoke<void>("register_project", { path, name }),
  rename: (id: string, name: string) =>
    invoke<void>("rename_project", { id, name }),
  remove: (id: string) => invoke<void>("remove_project", { id }),
};
