import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Folder, FolderPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { projectService, type ProjectEntry } from "@/services/project.service";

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
  return typeof error === "string" ? error : "The project operation could not be completed.";
}

export function ProjectsPage() {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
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
    onSuccess: async () => {
      setEditor(null);
      await client.invalidateQueries({ queryKey });
    },
  });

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
  const busy = picker.isPending || update.isPending;

  return (
    <section className="mx-auto grid max-w-5xl gap-4" aria-labelledby="projects-title">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="projects-title" className="text-xl font-semibold tracking-tight">Projects</h1>
          <p className="text-sm text-muted-foreground">Register and organize your local project directories.</p>
        </div>
        <Button disabled={busy} onClick={() => { update.reset(); picker.mutate(); }}>
          <FolderPlus aria-hidden="true" /> {picker.isPending ? "Selecting…" : "Add project"}
        </Button>
      </header>

      {picker.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(picker.error)}</p>}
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
                {update.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(update.error)}</p>}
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
