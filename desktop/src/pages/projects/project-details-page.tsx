import { Tabs } from "@base-ui/react/tabs";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Box, ChevronRight, Code2, Copy, FolderCode, GitBranch, Layers3, MoreHorizontal } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/toast";
import type { ProjectEntry } from "@/services/project.service";
import { errorMessage, useProjectEditor } from "./project-editor";
import { GitDetails, gitHeadLabel, useProjectGit } from "./project-git";
import { projectDetailsRegistryQuery } from "./project-queries";
import { RunProfiles } from "./run-profiles";
import { ProjectScripts } from "./project-scripts";
import { ProjectRuntime } from "./project-runtime";
import { PROJECTS_PATH, projectDetailsState, projectTab, projectTabs } from "./project-route";
import { LanguageBadges, ProjectAvailability, TechnologyRows, useProjectTechnologies } from "./project-technologies";

const backLinkClass = "inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

export function ProjectDetailsPage() {
  const { projectId = "" } = useParams();
  const query = useQuery(projectDetailsRegistryQuery(projectId));
  const state = projectDetailsState(projectId, query);

  if (state.status === "ready") {
    return <ProjectDetails key={state.project.id} project={state.project} registryError={query.isError} refreshRegistry={() => void query.refetch()} />;
  }

  return (
    <section className="mx-auto grid max-w-4xl gap-4" aria-labelledby="project-details-title">
      <Link className={backLinkClass} to={PROJECTS_PATH}>
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to Projects
      </Link>
      <h1 id="project-details-title" className="text-xl font-semibold tracking-tight">
        {state.status === "missing" ? "Project not found" : "Project details"}
      </h1>
      {state.status === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading project…</p>}
      {state.status === "missing" && <p className="text-sm text-muted-foreground">This project registration is no longer available.</p>}
      {state.status === "error" && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>Retry</Button>
        </div>
      )}
    </section>
  );
}

function ProjectDetails({ project, registryError, refreshRegistry }: {
  project: ProjectEntry;
  registryError: boolean;
  refreshRegistry: () => void;
}) {
  const navigate = useNavigate();
  const notify = useToast();
  const editor = useProjectEditor(() => void navigate(PROJECTS_PATH, { replace: true }));
  const [params, setParams] = useSearchParams();
  const tab = projectTab(params.get("tab"));
  const technology = useProjectTechnologies(project, true, tab === "overview" || tab === "technologies");
  const git = useProjectGit(project, tab === "overview" || tab === "git");
  const registeredAt = new Date(project.registeredAt);
  const validRegistrationDate = Number.isFinite(registeredAt.getTime());

  async function copyPath() {
    try {
      await writeClipboard(project.path);
      notify({ type: "success", title: "Project path copied", description: `Copied the location of “${project.name}”.` });
    } catch {
      notify({ type: "error", title: "Could not copy project path", description: "You can select and copy the location from Project information." });
    }
  }

  const stack = technology.data;
  const summary = [
    { label: "Languages", icon: Code2, value: stack?.technologies.length },
    { label: "Frameworks", icon: Layers3, value: stack?.frameworks.length },
    { label: "Package managers", icon: Box, value: stack?.packageManagers.length },
    { label: "Git branch", icon: GitBranch, value: git.repository && gitHeadLabel(git.repository.head) },
  ];

  const technologyCard = (
    <Card>
      <CardContent className="grid gap-3">
        <h2 className="text-sm font-medium">Technology stack</h2>
        <div className="grid gap-1.5">
          <h3 className="text-xs text-muted-foreground">Languages</h3>
          {stack?.technologies.length ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <LanguageBadges technologies={stack.technologies} />
            </div>
          ) : <span className="text-xs text-muted-foreground">—</span>}
        </div>
        <TechnologyRows technology={technology} projectName={project.name} />
      </CardContent>
    </Card>
  );
  const gitCard = <Card><CardContent><GitDetails git={git} projectName={project.name} /></CardContent></Card>;

  return (
    <section className="mx-auto grid max-w-4xl gap-4" aria-labelledby="project-details-title">
      <nav className="flex min-w-0 items-center gap-2 border-b border-border pb-3" aria-label="Breadcrumb">
        <Link to={PROJECTS_PATH} className={`shrink-0 ${backLinkClass}`} aria-label="Back to Projects">
          <ArrowLeft aria-hidden="true" className="size-4" /> Projects
        </Link>
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <span aria-current="page" className="truncate text-sm">{project.name}</span>
      </nav>

      <header className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <FolderCode className="size-5" aria-hidden="true" />
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <h1 id="project-details-title" className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{project.name}</h1>
          <ProjectAvailability availability={project.availability} />
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{project.path}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${project.name}`} />}>
            <MoreHorizontal aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem onClick={refreshRegistry}>Refresh availability</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void copyPath()}>Copy path</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={editor.isPending} onClick={() => editor.open({ action: "rename", project }, project.name)}>Rename</DropdownMenuItem>
            <DropdownMenuItem disabled={editor.isPending} variant="destructive"
              onClick={() => editor.open({ action: "remove", project }, project.name)}>Remove registration</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {registryError && <p role="status" className="text-xs text-muted-foreground">Availability refresh failed. Showing the last known state.</p>}

      <Tabs.Root value={tab} onValueChange={(value) => {
        if (typeof value !== "string") return;
        const next = new URLSearchParams(params);
        if (value === "overview") next.delete("tab");
        else next.set("tab", value);
        setParams(next, { replace: true, preventScrollReset: true });
      }}>
        <Tabs.List aria-label="Project details" className="mb-3 flex flex-wrap gap-3 border-b border-border">
          {Object.entries(projectTabs).map(([value, label]) => (
            <Tabs.Tab key={value} value={value}
              className="-mb-px border-b-2 border-transparent px-0.5 py-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-active:border-primary data-active:text-primary">
              {label}
            </Tabs.Tab>
          ))}
        </Tabs.List>

        <Tabs.Panel value="overview" className="grid min-w-0 gap-3">
          <dl className="grid grid-cols-2 gap-2 xl:grid-cols-4">
            {summary.map(({ label, icon: Icon, value }) => (
              <Card key={label} size="sm" className="min-w-0">
                <CardContent className="grid gap-1.5">
                  <dt className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
                    {label}<Icon aria-hidden="true" className="size-3.5 shrink-0" />
                  </dt>
                  <dd className="text-sm font-semibold [overflow-wrap:anywhere]">{value ?? "—"}</dd>
                </CardContent>
              </Card>
            ))}
          </dl>
          {technologyCard}
          {gitCard}
          <Card>
            <CardContent className="grid gap-2">
              <h2 className="text-sm font-medium">Project information</h2>
              <dl className="grid gap-2 text-sm">
                <div className="grid gap-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">Location</dt>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="Copy project path" onClick={() => void copyPath()}>
                      <Copy aria-hidden="true" />
                    </Button>
                  </div>
                  <dd className="select-text text-xs [overflow-wrap:anywhere]">{project.path}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-border pt-2">
                  <dt className="text-muted-foreground">Registered</dt>
                  <dd>{validRegistrationDate ? (
                    <time dateTime={registeredAt.toISOString()}>{registeredAt.toLocaleDateString()}</time>
                  ) : "Unavailable"}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </Tabs.Panel>
        <Tabs.Panel value="technologies">{technologyCard}</Tabs.Panel>
        <Tabs.Panel value="git">{gitCard}</Tabs.Panel>
        <Tabs.Panel value="runtime"><ProjectRuntime project={project} /></Tabs.Panel>
        <Tabs.Panel value="scripts"><ProjectScripts project={project} /></Tabs.Panel>
        <Tabs.Panel value="profiles"><RunProfiles project={project} /></Tabs.Panel>
      </Tabs.Root>
      {editor.dialog}
    </section>
  );
}

async function writeClipboard(path: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(path);
      return;
    } catch {
      // Some WebViews gate the Clipboard API. Try the user-initiated DOM copy.
    }
  }
  const previouslyFocused = document.activeElement;
  const field = document.createElement("textarea");
  field.className = "sr-only";
  field.value = path;
  field.readOnly = true;
  field.tabIndex = -1;
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
  } finally {
    field.remove();
    if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true });
  }
}
