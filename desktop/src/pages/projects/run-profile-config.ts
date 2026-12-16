import type { ProjectCommandGroup } from "../../services/project.service.ts";

export interface ProfileConfig {
  name: string;
  executable: string;
  args: string[];
  directory: string;
}

type ScriptSource = { name: string; directory: string; managers: string[] };

export const nodeManagers = ["npm", "pnpm", "Yarn", "Bun"] as const;

export function scriptProfile(source: ScriptSource, manager?: string): ProfileConfig {
  const known = nodeManagers.filter((choice) => source.managers.includes(choice));
  const selected = manager ?? (known.length === 1 ? known[0] : undefined);
  const executable = nodeManagers.find((choice) => selected === choice)?.toLowerCase() ?? "";
  return {
    name: source.name,
    executable,
    args: executable ? ["run", source.name] : [],
    directory: source.directory,
  };
}

export function profilePreview({ executable, args }: Pick<ProfileConfig, "executable" | "args">) {
  return [executable || "(executable)", ...args]
    .map((token) => /^[\w./@+-]+$/.test(token) ? token : JSON.stringify(token))
    .join(" ");
}

export function filterDiscoveredCommands(groups: ProjectCommandGroup[], search: string) {
  const term = search.trim().toLowerCase();
  if (!term) return groups;
  return groups.map((group) => {
    const matches = (...fields: string[]) =>
      [group.package ?? "", group.directory, ...fields].some((field) => field.toLowerCase().includes(term));
    return {
      ...group,
      scripts: group.scripts.filter((script) => matches(script.name, script.command)),
      suggestions: group.suggestions.filter((command) => matches(command.command, command.manager)),
    };
  }).filter((group) => group.scripts.length || group.suggestions.length);
}

export function profileDialogNavigation(pickerOpen: boolean, reviewing: boolean) {
  return {
    open: pickerOpen || reviewing,
    pickerVisible: pickerOpen && !reviewing,
    canGoBack: pickerOpen && reviewing,
  };
}
