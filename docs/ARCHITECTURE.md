# DevApsis — Technical architecture

Version 1.0 draft. Proposed: Tauri 2 + Rust + React/Vite/TypeScript, pnpm, Tailwind/shadcn, TanStack Query, Zustand only for client UI state, SQLite, Tokio and sysinfo. Validate exact dependency versions and licenses during setup. Avoid unnecessary monorepo crates until needed.

## Architecture
React UI -> typed Tauri IPC -> Rust application services -> native platform adapters / SQLite. Events flow from Rust to UI for logs and lifecycle updates. Native core is authoritative; UI never has unrestricted shell or filesystem permissions. No HTTP server, cloud backend, Next.js or NestJS needed for beta.

```text
devapsis/
  src/                  # React feature modules
    features/{overview,projects,processes,ports,logs,doctor,settings}/
    components/
    lib/ipc/
  src-tauri/
    src/
      commands/          # IPC validation and mapping
      domain/            # types, rules, policies
      services/          # orchestration and discovery
      platform/          # macOS adapter behind traits
      persistence/       # SQLite repository and migrations
    capabilities/
    migrations/
  tests/
  docs/
  README.md
```

## Native interfaces
- SystemProbe: snapshot metrics, list processes, list TCP listeners; return data plus coverage and timestamps.
- ProjectDetector: inspect bounded, approved project roots without executing repository code.
- ProcessSupervisor: spawn explicit executable and argv, stream logs, track process identity, stop owned process groups safely; document daemonized-child limitations.
- DiagnosticEngine: pure rules over immutable snapshots and user-declared expectations; no side effects.
- ProjectRepository: persist project metadata, command definitions and settings transactionally.

macOS adapter: evaluate sysinfo for process/metric coverage and native APIs or controlled lsof invocation for socket ownership. Do not assume privileged visibility. Resolve executables against explicitly supported PATH/runtime configuration; GUI-launched apps may differ from interactive shells. Do not source arbitrary shell profiles automatically.

## Domain contracts
Project: id, canonical root, display name, detected frameworks, trusted command IDs, expected endpoints.
ProcessIdentity: pid, start marker, executable when available; platform-specific stable identity evidence.
Listener: address, family, protocol, port, optional process identity, coverage.
CommandSpec: executable, argv, cwd, env references, expected endpoints, trust fingerprint.
Diagnostic: rule ID, severity, status (pass/fail/unknown/notApplicable), evidence, suggested actions, timestamp.
ManagedRun: run ID, project ID, command ID, process identity, lifecycle state, exit status.

IPC examples: get_system_snapshot, list_processes, list_listeners, import_project, list_projects, save_command, approve_command, start_run, stop_run, restart_run, run_diagnostics, get_settings. Return structured errors; validate IDs and paths in Rust. Never pass arbitrary shell text from UI into a generic execute endpoint. Generate or contract-test TS types against Rust serialization.

## Lifecycle and storage
Managed runs: starting -> running -> stopping -> exited/failed; serialize actions per run, handle races, prevent stale PID use. Default shutdown policy: ask user before stopping owned active runs; document behavior on crash and recovery; do not silently adopt or terminate recovered PIDs. SQLite stores only project settings, command metadata and preferences. No log persistence by default; redact output best-effort, keep bounded in-memory logs. Secret values supplied via approved environment sources, not database or exported reports. Avoid duplicating native state in Zustand.

## Overview metric history

CPU and RAM history use successful TanStack Query update times as frontend receipt times. A mounted card records each valid utilization value in the 0–100% range once per receipt time. Cached readings from before mount, failed refreshes, and unavailable values contribute no samples. Equal values from distinct successful refreshes count separately.

Each card retains up to 60 samples in the window from 60 seconds ago (exclusive) to the current time (inclusive). The window advances while the card is mounted even when no requests succeed. The average and peak use only retained measurements. A gap of at least two seconds between valid receipts breaks the plotted line. The chart labels its last reading stale after two seconds without a valid receipt. Tooltips display the original receipt time.

Navigating away from Overview discards the card histories and stops their polling and display timers. Returning starts new histories with the next successful refresh. The display timers do not request measurements.

## Mounted volume monitoring

`get_disk_info` creates a new sysinfo `Disks` snapshot for each request on Tauri's blocking pool. It asks for storage capacity and media kind, leaving I/O counters disabled. New snapshots reflect mount changes without persistent disk state or access to the CPU and RAM sampler lock. Overview polls every five seconds while mounted and foregrounded. Its last successful refresh time is the frontend receipt time.

The app displays all entries returned by sysinfo. On macOS, sysinfo filters on CoreFoundation's browsable and local volume properties. Hidden system mounts and SMB shares may be omitted. CoreFoundation can report `/System/Volumes/Data` as browsable even when `mount` marks it `nobrowse`. Inaccessible volume metadata can also result in missing entries. Mount points identify volume rows for the current snapshot. Non-UTF-8 text uses replacement characters for display. Sysinfo reports media kind on a best-effort basis. On macOS its removable flag can also include ejectable or external devices.

Capacity is per mounted filesystem. APFS volumes can share a container and its available space, so the app displays no sum of volume capacities. Sysinfo on macOS prefers space available for important usage, which can include reclaimable space, and falls back to the ordinary available-capacity value. Used bytes are total minus available, and utilization is used divided by total. These derived values describe capacity unavailable for new use under the reported estimate. `df` can report different available and used values because it uses filesystem block statistics. A zero total marks the capacity unavailable. An available value above the total leaves only total capacity visible. With a positive total, zero available is displayed as reported. Sysinfo's numeric API may also return zero when it cannot read the available-space property. Its public API cannot distinguish those cases or reliably distinguish an empty discovery result from every underlying enumeration failure.

## Testing
Rust unit tests for rules and parsing; fixture tests for process/socket outputs; integration tests with disposable local TCP servers and child processes; frontend component tests for unknown/empty/error states; native macOS smoke tests for IPC, lifecycle and app packaging. CI runs formatting, Clippy, tests, TypeScript checks, lint and builds. Linux/Windows CI can check portable code but is not a platform support claim. Record actual environment and results; no fabricated passing tests.
