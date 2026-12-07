export function AppStatusbar() {
  return (
    <footer className="flex h-8 shrink-0 items-center justify-between border-t px-4 text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <span className="size-1.5 rounded-full bg-primary" />
        <span>Local workspace</span>
      </div>

      <div className="flex items-center gap-3">
        <span>DevApsis</span>
        <span>v0.1.0</span>
      </div>
    </footer>
  );
}
