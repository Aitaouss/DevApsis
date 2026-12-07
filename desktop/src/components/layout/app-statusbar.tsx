import { usePlatform } from "@/hooks/use-platform";

export function AppStatusbar() {
  const { data, isPending, isError } = usePlatform();

  const platformName =
    data === "macos"
      ? "macOS"
      : data === "windows"
        ? "Windows"
        : data === "linux"
          ? "Linux"
          : (data ?? "Unknown");

  return (
    <footer className="flex h-8 shrink-0 items-center justify-between border-t px-4 text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <span
          className={`size-1.5 rounded-full ${
            isError
              ? "bg-destructive"
              : isPending
                ? "bg-muted-foreground"
                : "bg-primary"
          }`}
        />

        <span>
          {isPending
            ? "Connecting to native engine..."
            : isError
              ? "Native command failed"
              : "Native engine connected"}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span>
          {isPending ? "Detecting..." : isError ? "Unavailable" : platformName}
        </span>

        <span>v0.1.0</span>
      </div>
    </footer>
  );
}
