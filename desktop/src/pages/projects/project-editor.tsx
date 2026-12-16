import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { projectService, type ProjectEntry } from "@/services/project.service";
import { projectsQuery, projectGitKey, projectRuntimeKey, projectTechnologiesKey } from "./project-queries";

type Editor =
  | { action: "add"; path: string }
  | { action: "rename"; project: ProjectEntry }
  | { action: "remove"; project: ProjectEntry };

export function errorMessage(error: unknown) {
  return typeof error === "string" && error.trim() ? error : "An unexpected error occurred. Try again.";
}

export function useProjectEditor(onRemoved?: () => void) {
  const client = useQueryClient();
  const notify = useToast();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState("");

  function open(editor: Editor, name: string) {
    update.reset();
    setName(name);
    setEditor(editor);
  }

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
      if (editor.action === "rename") {
        client.setQueryData(projectsQuery.queryKey, (projects) =>
          projects?.map((project) => project.id === editor.project.id ? { ...project, name: name.trim() } : project),
        );
      }
      if (editor.action === "remove") {
        client.setQueryData(projectsQuery.queryKey, (projects) =>
          projects?.filter((project) => project.id !== editor.project.id),
        );
        client.removeQueries({ queryKey: projectTechnologiesKey(editor.project.id), exact: true });
        client.removeQueries({ queryKey: projectGitKey(editor.project.id), exact: true });
        client.removeQueries({ queryKey: projectRuntimeKey(editor.project.id), exact: true });
        onRemoved?.();
      }
      await client.invalidateQueries({ queryKey: projectsQuery.queryKey });
    },
    onError: (error, { editor, name }) => {
      const title = { add: "Could not register project", rename: "Could not rename project", remove: "Could not remove registration" };
      const projectName = editor.action === "add" ? name.trim() : editor.project.name;
      const reason = errorMessage(error);
      notify({ type: "error", title: title[editor.action], description: projectName ? `“${projectName}”. ${reason}` : reason });
    },
  });

  const title = editor?.action === "add" ? "Add project"
    : editor?.action === "rename" ? "Rename project" : "Remove registration";

  const dialog = (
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
  );

  return { open, dialog, isPending: update.isPending };
}
