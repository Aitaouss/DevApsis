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

export const projectService = {
  list: () => invoke<ProjectEntry[]>("list_projects"),
  pick: () => invoke<ProjectSelection | null>("pick_project_directory"),
  register: (path: string, name: string) =>
    invoke<void>("register_project", { path, name }),
  rename: (id: string, name: string) =>
    invoke<void>("rename_project", { id, name }),
  remove: (id: string) => invoke<void>("remove_project", { id }),
};
