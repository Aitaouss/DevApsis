import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, Copy, Folder, Plus, ShieldCheck, SquareTerminal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DialogPopup } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { ProjectEntry } from "@/services/project.service";
import { projectTechnologiesQuery } from "./project-queries";
import { filterDiscoveredCommands, profileDialogNavigation, nodeManagers, profilePreview, scriptProfile, type ProfileConfig } from "./run-profile-config";

const statusLabels = {
  available: "Configured · Directory available",
  missing: "Working directory missing",
  inaccessible: "Working directory inaccessible",
  unsafe: "Unsafe working directory",
  unsupported: "Directory validation unsupported",
};

type Profile = { id: string; config: ProfileConfig; status: keyof typeof statusLabels };
type Editor = { id?: string; config: ProfileConfig; remove?: boolean; script?: Parameters<typeof scriptProfile>[0]; manager?: string };
const emptyProfile: ProfileConfig = { name: "", executable: "", args: [], directory: "." };

export function RunProfiles({ project }: { project: ProjectEntry }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [showSources, setShowSources] = useState(false);
  const [search, setSearch] = useState("");
  const pickerButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const openedFromPicker = useRef(false);
  const pickerScroll = useRef<HTMLDivElement>(null);
  const lastCommand = useRef<{ button: HTMLButtonElement; scrollTop: number } | null>(null);
  const notify = useToast();
  const client = useQueryClient();
  const key = ["run-profiles", project.id] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => invoke<Profile[]>("list_run_profiles", { projectId: project.id }),
    networkMode: "always",
    retry: false,
  });
  const available = project.availability === "available";
  const sources = useQuery(projectTechnologiesQuery(project, showSources));
  const groups = sources.data?.commandGroups ?? [];
  const matches = filterDiscoveredCommands(groups, search);
  const navigation = profileDialogNavigation(showSources, editor !== null);
  useLayoutEffect(() => {
    if (navigation.canGoBack) reviewTitle.current?.focus();
    if (navigation.pickerVisible && lastCommand.current) {
      const { button, scrollTop } = lastCommand.current;
      if (pickerScroll.current) pickerScroll.current.scrollTop = scrollTop;
      (button.isConnected ? button : searchInput.current)?.focus({ preventScroll: true });
    }
  }, [navigation.canGoBack, navigation.pickerVisible]);
  const update = useMutation({
    networkMode: "always",
    mutationFn: (current: Editor) => current.remove
      ? invoke("remove_run_profile", { projectId: project.id, id: current.id })
      : invoke("save_run_profile", { projectId: project.id, id: current.id ?? null, config: current.config }),
    onSuccess: async (_, current) => {
      setShowSources(false);
      setEditor(null);
      notify({ type: "success", title: current.remove ? "Run profile removed" : "Run profile saved", description: current.config.name });
      await client.invalidateQueries({ queryKey: key, exact: true });
    },
    onError: (error) => notify({ type: "error", title: "Run profile change failed", description: String(error) }),
  });

  function open(next: Editor) {
    update.reset();
    openedFromPicker.current = showSources;
    setEditor(next);
  }

  function editConfig(patch: Partial<ProfileConfig>) {
    setEditor((current) => current && ({ ...current, config: { ...current.config, ...patch } }));
  }

  function chooseCommand(button: HTMLButtonElement, next: Editor) {
    lastCommand.current = { button, scrollTop: pickerScroll.current?.scrollTop ?? 0 };
    open(next);
  }

  function fromScript(button: HTMLButtonElement, name: string, directory: string, managers: string[]) {
    const script = { name, directory, managers };
    const config = scriptProfile(script);
    chooseCommand(button, { config, script, manager: config.executable ? managers[0] : "" });
  }

  return (
    <section className="grid min-w-0 gap-3" aria-labelledby="profiles-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="profiles-heading" className="text-base font-medium">Run profiles</h2>
          <p className="text-sm text-muted-foreground">Review and save command configurations for this project.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!available} aria-haspopup="dialog" ref={pickerButton}
            onClick={() => { openedFromPicker.current = true; lastCommand.current = null; setSearch(""); setShowSources(true); }}>From discovered command</Button>
          <Button size="sm" disabled={!available} onClick={() => open({ config: emptyProfile })}>New profile</Button>
        </div>
      </div>
      {!available && <p className="text-sm text-muted-foreground">The project directory is unavailable. Saved profiles remain listed.</p>}
      {query.isPending && <p role="status" className="text-sm text-muted-foreground">Loading run profiles…</p>}
      {query.isError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
        <p className="text-destructive">{String(query.error)}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Retry</Button>
      </div>}
      {query.data?.length === 0 && <p className="text-sm text-muted-foreground">No run profiles saved.</p>}
      {query.data?.map((profile) => (
        <Card key={profile.id} size="sm"><CardContent className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium [overflow-wrap:anywhere]">{profile.config.name}</h3>
            <Badge variant="secondary">{statusLabels[profile.status]}</Badge>
          </div>
          <code className="text-xs [overflow-wrap:anywhere]">{profilePreview(profile.config)}</code>
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{profile.config.directory === "." ? "Project root (.)" : profile.config.directory}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!available}
              onClick={() => open({ id: profile.id, config: profile.config })}>Edit</Button>
            <Button size="sm" variant="outline" disabled={!available}
              onClick={() => open({ config: { ...profile.config, name: `${Array.from(profile.config.name).slice(0, 113).join("")} (copy)` } })}>Duplicate</Button>
            <Button size="sm" variant="ghost"
              onClick={() => open({ id: profile.id, config: profile.config, remove: true })}>Remove</Button>
          </div>
        </CardContent></Card>
      ))}
      <Dialog.Root open={navigation.open} onOpenChange={(open) => {
        if (!open && !update.isPending) { setShowSources(false); setEditor(null); }
      }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/50" />
          <DialogPopup initialFocus={() => navigation.pickerVisible ? searchInput.current : true}
            finalFocus={() => openedFromPicker.current ? pickerButton.current ?? true : true} className="max-h-[85dvh] max-w-lg overflow-y-auto">
            {showSources && (
              <div hidden={!navigation.pickerVisible} className={navigation.pickerVisible ? "grid max-h-[calc(85dvh-2rem)] min-h-0 gap-3" : "hidden"}>
                {navigation.pickerVisible && <div>
                  <Dialog.Title className="font-semibold">Choose a discovered command</Dialog.Title>
                  <Dialog.Description className="text-sm text-muted-foreground">Select a command to review its profile before saving.</Dialog.Description>
                </div>}
                <Input ref={searchInput} type="search" value={search} aria-label="Search discovered commands"
                  placeholder="Search commands or packages…" onChange={(event) => setSearch(event.target.value)} />
                <div ref={pickerScroll} className="min-h-0 max-h-[45dvh] overflow-y-auto px-1 py-1">
                  {sources.isFetching && <p role="status" className="text-sm text-muted-foreground">Scanning commands…</p>}
                  {sources.isError && (
                    <div className="grid justify-items-start gap-2">
                      <p role="alert" className="text-sm text-destructive">Could not refresh discovered commands.</p>
                      <Button size="sm" variant="outline" onClick={() => void sources.refetch()}>Retry discovery</Button>
                    </div>
                  )}
                  {sources.data?.unavailable && <p className="text-sm text-muted-foreground">Command discovery is unavailable.</p>}
                  {!!sources.data?.incompleteReasons.length && <p className="text-sm text-muted-foreground">The discovery scan was incomplete.</p>}
                  {sources.data && !sources.data.unavailable && !matches.length && (
                    <p role="status" className="text-sm text-muted-foreground">{groups.length ? "No commands match your search." : "No commands found."}</p>
                  )}
                  <div className="grid gap-3">
                    {matches.map((group) => (
                      <section key={group.directory} className="grid gap-2 rounded-panel border border-border p-2">
                        <div className="min-w-0 [overflow-wrap:anywhere]">
                          <h3 className="text-sm font-medium">{group.package ?? (group.directory === "." ? "Project root" : group.directory)}</h3>
                          <p className="text-xs text-muted-foreground">{group.directory}</p>
                        </div>
                        {!!group.scripts.length && <div>
                          <h4 className="px-2 text-xs text-muted-foreground">Declared scripts</h4>
                          {group.scripts.map((script) => (
                            <CommandRow key={script.name} name={script.name} preview={script.command}
                              onSelect={(button) => fromScript(button, script.name, group.directory, group.nodeManagers)} />
                          ))}
                        </div>}
                        {!!group.suggestions.length && <div>
                          <h4 className="px-2 text-xs text-muted-foreground">Suggested commands</h4>
                          {group.suggestions.map((item) => (
                            <CommandRow key={item.command} name={item.command} preview={profilePreview(item)}
                              onSelect={(button) => chooseCommand(button, { config: { name: item.command, executable: item.executable, args: item.args, directory: group.directory } })} />
                          ))}
                        </div>}
                      </section>
                    ))}
                  </div>
                </div>
                <Dialog.Close render={<Button type="button" variant="outline" className="justify-self-end" />}>Cancel</Dialog.Close>
              </div>
            )}
            {editor && <form className="grid gap-3" onSubmit={(event) => {
              event.preventDefault();
              if (!update.isPending) update.mutate(editor);
            }}>
              {navigation.canGoBack && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground"
                    disabled={update.isPending} onClick={() => { update.reset(); setEditor(null); }}>
                    <ArrowLeft aria-hidden="true" /> Commands
                  </Button>
                  <span className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground" aria-label="Step 2 of 2">
                    <span aria-hidden="true" className="h-1 w-3 rounded-full bg-primary" />
                    <span aria-hidden="true" className="h-1 w-3 rounded-full bg-primary" /> 2 of 2
                  </span>
                </div>
              )}
              <div className="flex items-center gap-3 border-b border-border pb-3">
                {!editor.remove && <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <SquareTerminal className="size-4" />
                </span>}
                <div className="grid gap-1">
                  <Dialog.Title ref={reviewTitle} tabIndex={-1} className="text-base font-semibold">
                    {editor.remove ? "Remove run profile" : editor.id ? "Edit run profile" : "Configure run profile"}
                  </Dialog.Title>
                  <Dialog.Description className="text-sm text-muted-foreground">
                    {editor.remove ? `Remove “${editor.config.name}” from this project?` : "Customize your command before saving."}
                  </Dialog.Description>
                </div>
              </div>
              {!editor.remove && <fieldset disabled={update.isPending} className="grid min-w-0 gap-3">
                <label className="grid gap-1 text-sm">Profile name
                  <Input className="px-3" required maxLength={120} value={editor.config.name} onChange={(event) => editConfig({ name: event.target.value })} />
                </label>
                <div className={editor.script ? "grid gap-3 min-[460px]:grid-cols-2" : "grid"}>
                {editor.script && <label className="grid gap-1 text-sm">
                  Package manager{editor.script.managers.length > 1 ? " (conflicting evidence)" : !editor.script.managers.length ? " (unknown)" : ""}
                  <NativeSelect required
                    value={editor.manager ?? ""} onChange={(event) => {
                      const manager = event.target.value;
                      setEditor({ ...editor, manager, config: { ...scriptProfile(editor.script!, manager), name: editor.config.name, directory: editor.config.directory } });
                    }}>
                    <option value="">Select a package manager</option>
                    {nodeManagers.map((manager) => <option key={manager}>{manager}</option>)}
                  </NativeSelect>
                </label>}
                <label className="grid gap-1 text-sm">Executable
                  <Input className="px-3" required maxLength={1024} value={editor.config.executable} onChange={(event) => editConfig({ executable: event.target.value })} />
                </label>
                </div>
                <label className="grid gap-1 text-sm">Working directory
                  <span className="flex items-center gap-2">
                    <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <Input className="px-3" required maxLength={1024} value={editor.config.directory} onChange={(event) => editConfig({ directory: event.target.value })} />
                  </span>
                  <span className="text-xs text-muted-foreground">Relative to the project root.</span>
                </label>
                <div role="group" aria-label="Arguments" className="grid min-w-0 gap-2 border-t border-border pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">Arguments</span>
                    <Button type="button" size="sm" variant="outline" disabled={editor.config.args.length >= 64}
                      onClick={() => editConfig({ args: [...editor.config.args, ""] })}><Plus aria-hidden="true" /> Add argument</Button>
                  </div>
                  {editor.config.args.map((arg, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <span aria-hidden="true" className="w-5 shrink-0 text-xs tabular-nums text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
                      <Input className="px-3" aria-label={`Argument ${index + 1}`} maxLength={1024} value={arg} onChange={(event) =>
                        editConfig({ args: editor.config.args.map((value, i) => i === index ? event.target.value : value) })} />
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove argument ${index + 1}`}
                        onClick={() => editConfig({ args: editor.config.args.filter((_, i) => i !== index) })}><X aria-hidden="true" /></Button>
                    </div>
                  ))}
                </div>
                <div className="grid gap-2 rounded-panel border border-border bg-background p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm text-muted-foreground">
                      <SquareTerminal aria-hidden="true" className="size-4" /> Command preview
                    </span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="Copy command preview"
                      disabled={!editor.config.executable.trim()}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(profilePreview(editor.config));
                          notify({ type: "success", title: "Command preview copied" });
                        } catch {
                          notify({ type: "error", title: "Could not copy command preview" });
                        }
                      }}><Copy aria-hidden="true" /></Button>
                  </div>
                  <div className="flex items-start gap-2">
                    <span aria-hidden="true" className="text-xs text-primary">$</span>
                    <code dir="ltr" className="min-w-0 whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{profilePreview(editor.config)}</code>
                  </div>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    Directory: {editor.config.directory && !editor.config.directory.startsWith(".") ? `./${editor.config.directory}` : editor.config.directory || "—"}
                  </p>
                </div>
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-primary" /> Saving this profile only stores its configuration.
                </p>
              </fieldset>}
              {update.isError && <p role="alert" className="text-sm text-destructive">{String(update.error)}</p>}
              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <Dialog.Close render={<Button type="button" variant="outline" disabled={update.isPending} />}>Cancel</Dialog.Close>
                <Button type="submit" variant={editor.remove ? "destructive" : "default"} disabled={update.isPending}>
                  {editor.remove ? "Remove profile" : <><Check aria-hidden="true" /> Save profile</>}
                </Button>
              </div>
            </form>}
          </DialogPopup>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}


function CommandRow({ name, preview, onSelect }: { name: string; preview: string; onSelect: (button: HTMLButtonElement) => void }) {
  return (
    <button type="button" onClick={(event) => onSelect(event.currentTarget)}
      className="flex w-full min-w-0 items-center gap-2 rounded-nav p-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
      <SquareTerminal aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block text-sm font-medium">{name}</span>
        <code className="block whitespace-pre-wrap text-xs text-muted-foreground" dir="ltr">{preview}</code>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
