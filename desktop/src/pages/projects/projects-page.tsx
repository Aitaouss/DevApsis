import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Folder, FolderPlus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { bulkRegistrationNotification, discoveryNotification } from "./project-notifications";
import { ProjectTechnologies, projectTechnologiesKey } from "./project-technologies";
import { projectService, type ProjectEntry, type ProjectScan } from "@/services/project.service";

const queryKey = ["projects"] as const;

const availabilityLabels = {
  available: "Available",
  missing: "Missing",
  inaccessible: "Inaccessible",
};

type Editor =
  | { action: "add"; path: string }
  | { action: "rename"; project: ProjectEntry }
  | { action: "remove"; project: ProjectEntry };

function errorMessage(error: unknown) {
  return typeof error === "string" && error.trim() ? error : "An unexpected error occurred. Try again.";
}

export function ProjectsPage() {
  const client = useQueryClient();
  const notify = useToast();
  const [includeNested, setIncludeNested] = useState(false);
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [preview, setPreview] = useState<ProjectScan | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [failures, setFailures] = useState<Map<string, string>>(new Map());
  const [added, setAdded] = useState(0);
  const [name, setName] = useState("");
  const query = useQuery({
    queryKey,
    queryFn: projectService.list,
    staleTime: 0,
    networkMode: "always",
    retry: false,
  });

  const picker = useMutation({
    mutationFn: projectService.pick,
    networkMode: "always",
    onSuccess: (selection) => {
      if (selection) {
        setName(selection.defaultName);
        setEditor({ action: "add", path: selection.path });
      }
    },
    onError: (error) => notify({ type: "error", title: "Could not select a project directory", description: errorMessage(error) }),
  });

  const update = useMutation({
    networkMode: "always",
    mutationFn: ({ editor, name }: { editor: Editor; name: string }) => {
      switch (editor.action) {
        case "add": return projectService.register(editor.path, name);
        case "rename": return projectService.rename(editor.project.id, name);
        case "remove": return projectService.remove(editor.project.id);
      }
    },
    onSuccess: async (_, { editor, name }) => {
      const title = { add: "Project registered", rename: "Project renamed", remove: "Registration removed" };
      const description = editor.action === "add"
        ? `“${name.trim()}” was added to your projects.`
        : editor.action === "rename"
          ? `“${editor.project.name}” is now “${name.trim()}”.`
          : `“${editor.project.name}” was removed from your projects.`;
      notify({ type: "success", title: title[editor.action], description });
      setEditor(null);
      if (editor.action === "remove") {
        client.removeQueries({ queryKey: projectTechnologiesKey(editor.project.id), exact: true });
      }
      await client.invalidateQueries({ queryKey });
    },
    onError: (error, { editor, name }) => {
      const title = { add: "Could not register project", rename: "Could not rename project", remove: "Could not remove registration" };
      const projectName = editor.action === "add" ? name.trim() : editor.project.name;
      const reason = errorMessage(error);
      notify({ type: "error", title: title[editor.action], description: projectName ? `“${projectName}”. ${reason}` : reason });
    },
  });

  const discovery = useMutation({
    mutationFn: projectService.discover,
    networkMode: "always",
    onSuccess: (scan) => {
      setPreview(scan);
      const notification = discoveryNotification(scan);
      if (notification) notify(notification);
    },
    onError: (error) => notify({ type: "error", title: "Project discovery failed", description: errorMessage(error) }),
  });

  const bulk = useMutation({
    mutationFn: projectService.registerDiscovered,
    networkMode: "always",
    onSuccess: async (results) => {
      const registered = new Set<string>();
      const errors = new Map<string, string>();
      for (const { path, error } of results) {
        if (error !== null) errors.set(path, error);
        else registered.add(path);
      }
      setAdded((count) => count + registered.size);
      setFailures(errors);
      setSelected((paths) => paths.filter((path) => !registered.has(path)));
      setPreview((scan) => scan && {
        ...scan,
        candidates: scan.candidates.map((candidate) => registered.has(candidate.path)
          ? { ...candidate, alreadyRegistered: true } : candidate),
      });
      notify(bulkRegistrationNotification(registered.size, errors.size));
      if (registered.size) await client.invalidateQueries({ queryKey });
    },
    onError: (error, paths) => notify({
      type: "error",
      title: "Could not register selected projects",
      description: `Selected: ${paths.length}. ${errorMessage(error)}`,
    }),
  });

  function startDiscovery() {
    picker.reset();
    bulk.reset();
    setPreview(null);
    setSelected([]);
    setFailures(new Map());
    setAdded(0);
    discovery.mutate(includeNested);
  }

  function openEditor(action: "rename" | "remove", project: ProjectEntry) {
    update.reset();
    picker.reset();
    setName(project.name);
    setEditor({ action, project });
  }

  const filter = search.trim().toLowerCase();
  const projects = query.data?.filter((project) =>
    project.name.toLowerCase().includes(filter) || project.path.toLowerCase().includes(filter)
  );
  const title = editor?.action === "add" ? "Add project"
    : editor?.action === "rename" ? "Rename project" : "Remove registration";
  const busy = picker.isPending || update.isPending || discovery.isPending || bulk.isPending;

  return (
    <section className="mx-auto grid max-w-5xl gap-4" aria-labelledby="projects-title">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="projects-title" className="text-xl font-semibold tracking-tight">Projects</h1>
          <p className="text-sm text-muted-foreground">Register and organize your local project directories.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" className="accent-primary focus-visible:outline-2 focus-visible:outline-ring"
              checked={includeNested} disabled={busy} onChange={(event) => setIncludeNested(event.target.checked)} />
            Include nested projects
          </label>
          <Button variant="outline" disabled={busy} onClick={startDiscovery}>
            <Search aria-hidden="true" /> Discover projects
          </Button>
          <Button disabled={busy} onClick={() => { update.reset(); picker.mutate(); }}>
            <FolderPlus aria-hidden="true" /> {picker.isPending ? "Selecting…" : "Add project"}
          </Button>
        </div>
      </header>

      {discovery.isPending && <p role="status" className="text-sm text-muted-foreground">Discovering projects…</p>}
      {discovery.isError && <p className="text-sm text-destructive">{errorMessage(discovery.error)}</p>}
      {preview && (
        <Card aria-labelledby="discovery-title">
          <CardContent className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="discovery-title" className="text-sm font-semibold">Discovery results ({preview.candidates.length})</h2>
              <Button variant="ghost" disabled={busy} onClick={() => setPreview(null)}>Close preview</Button>
            </div>
            {preview.truncated && (
              <p role="status" className="text-sm text-muted-foreground">Scan limit reached. Results may be incomplete. Scan a smaller folder for more coverage.</p>
            )}
            {preview.skipped > 0 && (
              <p className="text-sm text-muted-foreground">Some directories could not be scanned ({preview.skipped}).</p>
            )}
            {preview.candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">No project markers found in the scanned directories.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={busy || !preview.candidates.some((project) => !project.alreadyRegistered)}
                    onClick={() => setSelected(preview.candidates.filter((project) => !project.alreadyRegistered).map((project) => project.path))}>
                    Select all available
                  </Button>
                  <Button variant="ghost" disabled={busy || !selected.length} onClick={() => setSelected([])}>Clear selection</Button>
                </div>
                <ul className="max-h-80 divide-y divide-border overflow-auto">
                  {preview.candidates.map((project) => (
                    <li key={project.path} className="grid gap-1 py-2">
                      <label className="flex min-w-0 items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-ring"
                          checked={selected.includes(project.path)} disabled={busy || project.alreadyRegistered}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setSelected((paths) => checked ? [...paths, project.path] : paths.filter((path) => path !== project.path));
                          }} />
                        <span className="min-w-0">
                          <span className="break-all font-medium">{project.name}</span>
                          <span className="block break-all font-mono text-xs text-muted-foreground">{project.path}</span>
                          <span className="mt-1 flex flex-wrap gap-1">
                            {project.alreadyRegistered && <Badge variant="success">Registered</Badge>}
                            {project.markers.map((marker) => <Badge key={marker} variant="secondary">{marker}</Badge>)}
                          </span>
                        </span>
                      </label>
                      {failures.has(project.path) && <p className="pl-5 text-sm text-destructive">{failures.get(project.path)}</p>}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-2">
                  <Button disabled={busy || !selected.length} onClick={() => bulk.mutate(selected)}>
                    {bulk.isPending ? "Registering…" : `Register selected (${selected.length})`}
                  </Button>
                  {added > 0 && <span className="text-sm text-muted-foreground">Projects added: {added}</span>}
                </div>
              </>
            )}
            {bulk.isError && <p className="text-sm text-destructive">{errorMessage(bulk.error)}</p>}
          </CardContent>
        </Card>
      )}

      {picker.isError && <p className="text-sm text-destructive">{errorMessage(picker.error)}</p>}
      {query.isPending && <p role="status" className="text-sm text-muted-foreground">Loading projects…</p>}
      {query.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(query.error)} {query.data && "Showing previously loaded registrations."}
          </p>
          <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
        </div>
      )}

      {query.data && (
        <Card>
          <CardContent className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input className="max-w-sm" type="search" aria-label="Search projects"
                placeholder="Search by name or path…" value={search}
                onChange={(event) => setSearch(event.target.value)} />
              <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
                Refresh
              </Button>
            </div>
            {projects?.length ? (
              <ul className="divide-y divide-border">
                {projects.map((project) => (
                  <li key={project.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1 basis-52">
                      <div className="flex flex-wrap items-center gap-2">
                        <Folder className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <h2 className="min-w-0 break-all text-sm font-medium">{project.name}</h2>
                        <Badge variant="outline">{availabilityLabels[project.availability]}</Badge>
                      </div>
                      <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{project.path}</p>
                      <ProjectTechnologies project={project} />
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" disabled={busy} aria-label={`Rename ${project.name}`}
                        onClick={() => openEditor("rename", project)}>Rename</Button>
                      <Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${project.name}`}
                        onClick={() => openEditor("remove", project)}>Remove</Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-sm text-muted-foreground">
                {query.data.length ? "No projects match your search." : "No registered projects yet. Select Add project to choose a directory."}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog.Root open={editor !== null} onOpenChange={(open) => {
        if (!open && !update.isPending) setEditor(null);
      }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Popup className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg">
            {editor && (
              <form className="grid gap-3" onSubmit={(event) => {
                event.preventDefault();
                if (!update.isPending) update.mutate({ editor, name });
              }}>
                <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
                <Dialog.Description className="break-all text-sm text-muted-foreground">
                  {editor.action === "remove"
                    ? `Remove “${editor.project.name}” from this list? Its files will stay on disk.`
                    : editor.action === "add" ? editor.path : editor.project.path}
                </Dialog.Description>
                {editor.action !== "remove" && (
                  <label className="grid gap-1.5 text-sm font-medium">
                    Project name
                    <Input required value={name} disabled={update.isPending}
                      onChange={(event) => setName(event.target.value)} />
                  </label>
                )}
                {update.isError && <p className="text-sm text-destructive">{errorMessage(update.error)}</p>}
                <div className="flex justify-end gap-2">
                  <Dialog.Close render={<Button type="button" variant="outline" disabled={update.isPending} />}>
                    Cancel
                  </Dialog.Close>
                  <Button type="submit" variant={editor.action === "remove" ? "destructive" : "default"}
                    disabled={update.isPending || (editor.action !== "remove" && !name.trim())}>
                    {update.isPending ? "Saving…" : editor.action === "remove" ? "Remove registration" : "Save project"}
                  </Button>
                </div>
              </form>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
