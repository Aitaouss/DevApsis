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

## Testing
Rust unit tests for rules and parsing; fixture tests for process/socket outputs; integration tests with disposable local TCP servers and child processes; frontend component tests for unknown/empty/error states; native macOS smoke tests for IPC, lifecycle and app packaging. CI runs formatting, Clippy, tests, TypeScript checks, lint and builds. Linux/Windows CI can check portable code but is not a platform support claim. Record actual environment and results; no fabricated passing tests.
