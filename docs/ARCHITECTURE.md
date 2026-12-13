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

## Process discovery

The Processes route owns the `get_process_info` query. It refreshes every three seconds in the foreground, supports manual refresh, and stops polling when the route unmounts. A failed refresh leaves the last snapshot and its timestamp visible with a stale indicator. The snapshot reports its native collection time and counts only the records and statuses it could read.

The Tauri command runs in the blocking pool. A separate mutex protects the process sampler and leaves CPU and RAM sampling independent. The sampler keeps one snapshot and one set of CPU baselines in memory. Requests closer together than sysinfo's minimum CPU interval reuse the last native snapshot. CPU is unavailable on first observation, after more than 12 seconds between refreshes, or when a process has no matching baseline. A PID paired with the OS start time identifies the process lifetime. The macOS start time is in epoch microseconds. The Linux adapter uses sysinfo's second-resolution start time, so a PID reused within the same second may be indistinguishable there. A PID alone does not identify a lifetime.

On macOS, the locked sysinfo 0.40.5 process implementation calls `KERN_PROCARGS2` even with argument, environment, and executable refresh disabled. DevApsis uses Darwin's read-only `proc_listallpids` and fixed-size `proc_pidinfo` records instead. It uses sysinfo's minimum interval (200 ms on macOS) and the same per-core percentage convention. The Linux adapter uses sysinfo with only CPU and memory refresh enabled and task enumeration disabled. Linux has not been smoke-tested. Process discovery on other platforms is unavailable. The feature collects no command lines, environment variables, executable paths, file contents, or process memory contents. The executable basename is unavailable when the process API cannot provide it through the selected metadata reads.

On macOS, process CPU is the increase in cumulative user and system CPU time divided by elapsed monotonic time, expressed as a percentage. 100% means one logical core, so multicore values can exceed 100%. RAM is resident bytes per process and is never added across processes. The running count reflects the OS-reported running or runnable state for returned rows. On macOS, a runnable process must also have at least one running thread in the task record to count. Access restrictions and short-lived processes can leave individual fields unavailable or omit rows entirely. Native statuses and timing can differ from macOS tooling that uses other sampling windows or process-state definitions.

The frontend classifies development-related processes using case-insensitive exact-name and family patterns for language runtimes, compilers, build tools, Git, Docker, database processes, editors, and language servers. Versioned Python names and known editor helper names are supported. Unknown names remain unclassified. The label does not imply that a process belongs to a project. The table renders up to 25 processes per page.

## Local network endpoint discovery

`get_port_info` takes no discovery parameters and runs on Tauri's blocking pool. An independent mutex serializes scans without holding the process, CPU, or RAM sampler locks. The Ports route polls every five seconds in the foreground, supports manual refresh, and stops polling when unmounted. Failed refreshes keep the last successful snapshot and its timestamp visibly marked as stale. macOS is the implemented platform. Other platforms return an explicit unsupported snapshot.

The macOS adapter uses Darwin `proc_listallpids`, `proc_pidinfo` with `PROC_PIDLISTFDS`, and `proc_pidfdinfo` with `PROC_PIDFDSOCKETINFO`. The descriptor layout and selected socket-record offsets were checked against the local SDK. Unsafe operations are confined to the libproc calls on initialized buffers, with explicit length and record-size validation. The collector decodes only local binding fields for IPv4 and IPv6. It never opens a socket, attempts a connection, transmits packets, reads payloads, or records remote addresses, process arguments, environment variables, or executable paths. There is no shell fallback or permission elevation.

TCP rows require the Darwin listening state. UDP rows require a nonzero local port and include sockets with a peer if the OS reports a local binding. IPv4 loopback covers 127/8; IPv6 covers `::1`. The unspecified addresses are wildcard bindings. IPv4-mapped IPv6 preserves IPv6 as the socket family and uses the embedded IPv4 address for scope classification. Unknown address flags produce an unavailable address and unknown scope. Non-loopback counts include known wildcard and specific-address bindings. Reachability depends on firewall, routing, NAT, and interface behavior.

The adapter reuses the process sampler's fixed-size identity reader before and after reading a process's sockets. PID and microsecond start time must agree to attribute ownership. If they cannot be verified, observed bindings remain visible with unknown ownership. Duplicate handles for one owner and binding are collapsed when Darwin exposes a usable handle or generation. Distinct owners, sockets, and address families remain separate. If no handle or generation is available, the descriptor distinguishes rows. IDs are opaque, local to the app run, and use the available socket and process lifetime evidence. They are display keys and cannot authorize actions against a socket or process.

The snapshot counts inspected processes, denied descriptor lists, incomplete process scans, unreadable socket records, and owners it could not verify. The endpoint count includes only returned records. Cold or racing kernel state can change coverage between snapshots. An empty result means no endpoints were visible to that scan. On the development Mac, three measured debug scans inspected 376 processes, encountered 176 access denials, and returned 48 endpoints in a 11,919-byte JSON payload. Native durations were 2.95, 2.01, and 1.94 ms. WebView IPC timings were higher because they include dispatch and serialization. These measurements describe the development machine.

## Testing
Rust unit tests for rules and parsing; fixture tests for process/socket outputs; integration tests with disposable local TCP servers and child processes; frontend component tests for unknown/empty/error states; native macOS smoke tests for IPC, lifecycle and app packaging. CI runs formatting, Clippy, tests, TypeScript checks, lint and builds. Linux/Windows CI can check portable code but is not a platform support claim. Record actual environment and results; no fabricated passing tests.
