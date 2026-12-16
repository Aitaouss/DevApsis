import { invoke } from "@tauri-apps/api/core";
import type { ProjectRuntimeSnapshot } from "../types/project-runtime.types";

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

export type TechnologyScanReason =
  | "depthLimit"
  | "directoryLimit"
  | "entryLimit"
  | "unreadableEntries"
  | "unsupportedNames"
  | "manifestBudgetLimit"
  | "manifestTooLarge"
  | "malformedManifest"
  | "malformedScripts"
  | "scriptLimit";

export interface ProjectCommandGroup {
  directory: string;
  package: string | null;
  nodeManagers: string[];
  scripts: { name: string; command: string }[];
  suggestions: { manager: string; command: string; executable: string; args: string[] }[];
}

export interface StackEvidence {
  name: string;
  confidence: "confirmed" | "possible" | "conflicting";
}

export interface TechnologyDetection {
  technologies: { name: string; confidence: "confirmed" | "possible" }[];
  frameworks: StackEvidence[];
  packageManagers: StackEvidence[];
  unavailable: boolean;
  incompleteReasons: TechnologyScanReason[];
  commandGroups: ProjectCommandGroup[];
}

// Serialize scans across cards. A card that unmounts while queued can skip its native call.
let technologyQueue: Promise<unknown> = Promise.resolve();
let activeTechnology: { id: string; result: Promise<TechnologyDetection> } | undefined;

function detectTechnologies(id: string, signal: AbortSignal): Promise<TechnologyDetection> {
  if (signal.aborted) return Promise.reject(signal.reason);
  // Navigation can cancel the query after IPC has started. Reuse that native request.
  if (activeTechnology?.id === id) return activeTechnology.result;

  const result = technologyQueue.then(async () => {
    signal.throwIfAborted();
    const request = invoke<TechnologyDetection>("detect_project_technologies", { id });
    activeTechnology = { id, result: request };
    try {
      return await request;
    } finally {
      activeTechnology = undefined;
    }
  });
  technologyQueue = result.catch(() => undefined);
  return result;
}

export type ProjectGitInspection =
  | { state: "notRepository" | "unavailable" | "failed" | "timedOut" }
  | {
      state: "repository";
      repository: {
        head: { state: "branch" | "unborn"; name: string } | { state: "detached" };
        workingTree: { staged: number; modified: number; untracked: number };
        upstream: { ahead: number; behind: number } | null;
        latestCommit: { hash: string; subject: string; timestamp: number } | null;
      };
    };

export const projectService = {
  inspectRuntime: (id: string) => invoke<ProjectRuntimeSnapshot>("inspect_project_runtime", { id }),
  inspectGit: (id: string) => invoke<ProjectGitInspection>("inspect_project_git", { id }),
  detectTechnologies,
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
