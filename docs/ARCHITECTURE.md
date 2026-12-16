# DevApsis — Technical architecture

## Implemented architecture

The React application in `desktop/src` invokes typed commands in `desktop/src-tauri/src/commands`. Rust models define the response shape, services collect native data, and state owns the independent samplers. TanStack Query manages route-scoped refresh and cached responses. Zustand stores local preferences and bounded in-memory metric history. The project registry uses local native storage. Managed service events are planned.

The local `main` window receives the `allow-monitoring` and `allow-project-registry` app permissions. The [security policy](SECURITY.md) describes the production CSP and separate Vite development policy.

| Command | Responsibility |
|---|---|
| `get_platform` | Report the native platform and demonstrate an IPC response |
| `get_system_info` | Read system identity and static host metadata |
| `get_cpu_info`, `get_memory_info` | Sample CPU and RAM with a shared sysinfo state |
| `get_disk_info` | Return the mounted filesystem snapshot |
| `get_process_info` | Return visible process metadata and usage |
| `get_port_info` | Scan visible local TCP and UDP bindings and resolve owners when possible |

The Vite entry chunk loads the application shell. Overview, Projects, Project Details, Settings, Processes, and Ports load through the router's existing Suspense boundary. Recharts loads separately for the utilization charts. The theme bootstrap remains a small separate local script so saved theme colors can apply before React mounts.

In Phase 3.8, the entry went from 517.21 kB (166.86 kB gzip) to 493.20 kB (160.85 kB gzip). The new Overview route is 20.00 kB (5.71 kB gzip). JavaScript under `dist/assets` went from 980.79 to 983.14 kB (306.15 to 308.99 kB gzip), across 11 and 18 chunks respectively. The existing 500 kB warning threshold remains in effect and the build emits no chunk-size warning.

On macOS, the optimized Phase 2.9 package was 4.43 MiB. A five-minute local run sampled the application and three WebKit helpers at 15-second intervals during route visits. After excluding the process-spawn sample, parent CPU was 0.0–1.3% and parent RSS 79.7–102.1 MiB. Observed helper CPU was 0.0–33.2%; summed application and helper RSS was 187.3–422.1 MiB and may count shared pages more than once. Overview was the most CPU-intensive route in this sample. These observations describe one development machine and session.

## Monitoring initialization and lifecycle

Tauri starts with an uninitialized CPU and RAM sampler. The first CPU or RAM request initializes it on Tauri's blocking pool. A failure is returned to both commands with its cause. For five seconds after failure, requests receive the same error. A request after that interval tries again. Platform identification, static system information, disks, processes, and ports have independent paths. The status bar reports whether the platform IPC request responded.

CPU and RAM share one mutex around the sysinfo sampler and initialization state. CPU initialization establishes a baseline. Utilization becomes available after sysinfo's minimum refresh interval. Elapsed time uses a monotonic clock. Faster CPU requests reuse the utilization value and original collection timestamp. RAM refreshes on every request. Disk enumeration is independent, and process and port collection each retain separate locks. Polling is driven by the mounted frontend routes. Native collection already dispatched before unmount can finish.

Each CPU, RAM, and disk response includes nullable `sampledAt` as Unix epoch milliseconds. CPU time marks completion of an eligible utilization refresh. RAM time marks completion of its memory refresh, and disk time marks completion of mounted-volume enumeration. An invalid wall clock produces `null`. Process and port snapshots retain their existing native timestamp semantics. The last successful IPC receipt displayed in the UI is TanStack Query's frontend update time and can advance when a cached native response arrives.

CPU and RAM poll every second, processes every three seconds, and disks and ports every five seconds. The shared options disable interval polling in the background and retry transient failures once. Unsupported Ports snapshots stop interval polling. The Processes query stops automatic requests when its native command reports an unsupported platform. Process and port manual refresh remains available on supported platforms. Each monitoring route has one display clock that pauses while the document is hidden, cleans up on unmount, and does not dispatch IPC.

Collecting means the first valid measurement is pending. Available data can remain visible during an active refresh. Unavailable means a measurement or usable collection time could not be supplied, and Unsupported describes platform capability. Error describes a failed request. The UI identifies retained values after a failed refresh and marks successful samples stale when the last valid native collection reaches twice the feature's polling interval. This gives five-second collectors a ten-second freshness threshold.

## Overview metric history

Overview groups system identity, CPU and RAM utilization, mounted volumes, and developer shortcuts. The CPU query is owned by Overview and supplies both system identity and the CPU card through a single subscription. CPU and RAM cards share the utilization layout and chart. They appear side by side when the dashboard itself has at least 48 rem of space, so the sidebar can change the arrangement at a fixed window width. Native disclosures expose secondary system, memory, and volume fields. The Processes and Ports shortcuts are route links with no monitoring subscriptions.

A dedicated in-memory Zustand store holds independent CPU and RAM series for the frontend session. Each series retains up to 60 valid utilization samples in the window from 60 seconds ago (exclusive) to the current time (inclusive). The mounted Overview prunes the window even when no requests succeed. Returning to Overview prunes expired samples and displays the remaining history. The store uses no persistence middleware or background timer, so it collects nothing while Overview is inactive.

Each point uses the native collection time and a finite utilization value from 0% to 100%. Repeated receipt of a cached timestamp is deduplicated. Equal utilization values from different native timestamps count separately. Missing, failed, future, and expired measurements add no points. The average and peak use only retained measurements. A gap of at least two seconds between valid collections breaks the plotted line. The chart marks its last valid measurement stale at two seconds and labels each tooltip with native collection time.

## Mounted volume monitoring

`get_disk_info` creates a new sysinfo `Disks` snapshot for each request on Tauri's blocking pool. It asks for storage capacity and media kind, leaving I/O counters disabled. New snapshots reflect mount changes without persistent disk state or access to the CPU and RAM sampler lock. The response groups the volume list under `disks` alongside its native collection timestamp.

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

Run `pnpm test` from `desktop/` with Node.js 22.18 or newer. Node's built-in test runner and TypeScript stripping cover deterministic formatting, history and freshness rules, process classification, list filtering and sorting, and pagination. These tests use no Tauri runtime and make no assumptions about host measurements. Run `cargo test --locked` from `desktop/src-tauri/`. Phase 2.9 CI uses standard macOS 15 ARM64 runners with Node 26.13.0, pnpm 11.9.0, and Rust 1.100.1. It installs locked dependencies and runs the frontend build and tests plus rustfmt, locked check, tests, and strict Clippy. The native discovery fixture uses disposable OS-assigned loopback sockets and needs ordinary permission to bind them.

On the development Mac during Phase 2.8.1, the debug process fixture returned 403 rows in a 76,874-byte JSON payload and took 1.97 ms initially and 1.73 ms on refresh. Three port fixture scans returned 40 endpoints in 9,925 bytes each and took 3.01, 2.38, and 2.79 ms. The timings measure the native collectors and exclude WebView IPC.

In a five-minute foreground debug session with route changes, 21 samples of the DevApsis parent process showed 0.0–6.9% CPU and 75.8–113.3 MiB resident memory. Resident memory went from 96.9 to 83.7 MiB. The sample excludes WebKit helper processes. Both utilization charts reached 59 retained points during steady polling. Web Inspector showed each route's requests stopping when another route took over. This run preceded the hidden-document display-clock guard and the unsupported Processes query guard, which do not change the observed foreground polling configuration.

## Project registry

The Projects route lists and edits registrations through local IPC using offline-capable queries. Availability is refreshed when opening the page or selecting Refresh. The native picker returns a canonical directory and a suggested name. Rust accepts registration only for the current picker selection and revalidates the directory before saving. Availability checks open the directory without enumerating its entries or reading project files.

The versioned `projects.json` registry lives in Tauri's per-user app-data directory. Records contain a stable registry-local ID, canonical path, name and registration time in Unix epoch milliseconds. Native mutations serialize through an advisory lock and write a synced temporary file before atomically replacing the registry. An unreadable, invalid or unsupported registry surfaces an error and keeps its existing contents. Missing directories remain registered. Removing a registration edits the registry only.

The main window receives thirteen project commands through `allow-project-registry`. Tauri's dialog plugin provides the directory picker from Rust. Its dialog and filesystem plugin commands receive no webview permissions.

### Automatic discovery

The native picker supplies the scan root. Rust scans it on the blocking pool and allows one scan at a time. On macOS and Linux, descriptor-relative opens reject symlinks at each path component. Discovery checks marker names and file types using metadata only. The scan includes the root and up to five descendant levels, with limits of 2,000 directory attempts (including the root), 25,000 directory entries and 250 candidates. Hidden directories, dependency folders and common build outputs are excluded beneath the chosen root. Depth and work limits flag potentially incomplete results, and unreadable descendants are counted and skipped.

Discovery stops at each detected project root by default, including registered roots. The Include nested projects option applies the same scan limits while continuing below detected roots.

The preview marks registered canonical paths and starts with no selection. Rust holds the latest preview in memory and accepts bulk registration only for its candidate paths. Before committing, it reopens each selected path without following symlinks and checks for duplicates against the locked registry. One atomic registry write stores the successful entries, with per-project errors for skipped entries. Picker cancellation produces no preview. Discovery is unavailable on other targets.

### Technology detection

The Projects page requests a scan by registered project ID. Rust resolves the stored directory and runs metadata-only detection on the blocking pool. The detector runs on macOS and Linux and shares discovery's descriptor-relative directory opens and exclusions. A scan can visit eight levels below the root, attempt up to 256 directories and examine up to 8,000 directory entries. The detector skips common cache and generated directories and gathers local file evidence before visiting children, with source directories first. Partial results report depth, directory and entry limits, unreadable entries or undecodable names.

Recognized source extensions provide confirmed language evidence. Manifest and configuration filenames provide possible evidence even when their contents are malformed. Ambiguous extensions such as `.h` produce no language evidence. Framework and package manager detection reuses this scan and app-session cache. Only `package.json`, `composer.json`, `Cargo.toml`, `pyproject.toml`, `requirements.txt`, `pom.xml` and `pubspec.yaml` may be opened. Reads use descriptor-relative no-follow opens and check the opened file is regular. Per-scan manifest budgets are 96 attempts and 2 MiB, with 128 KiB per file. Malformed structured manifests, file size and budget limits are reported with partial results. Lockfiles and executable config scripts provide filename evidence without being opened.

Known dependency and package-manager declarations provide confirmed evidence. Config filenames, pip requirements files and conventional block-form Flutter SDK declarations provide possible evidence. Several confirmed Node managers, Poetry and uv, or Maven and Gradle in the same directory produce conflicting evidence. Across separate monorepo directories those tools can coexist without a conflict. Evidenced dependencies are exact package names from recognized sections. Maven detection covers Spring Boot parents, direct dependencies and build plugins. Gradle scripts stay unevaluated and Flutter recognition covers the conventional SDK declaration. Results contain names and confidence only, with the scan status.

The Projects page serializes scan requests and lets users manually refresh. Technology, Git, and Runtime inspections share query entries by project ID across the list and details. Active results remain cached. Inactive entries are collected after 15 minutes. Navigation reuses fresh data and an in-flight request with the same key. Window focus and connectivity changes do not refresh cached results. A successful registry read removes inspection entries for deleted registrations and invalidates entries whose path or availability changed without triggering an immediate inspection.

### Git inspection

Expanded Projects rows load a Git snapshot by registered project ID. The refresh control repeats the inspection. The blocking command launches DevApsis in worker mode with a cleared environment. The parent drains the pipe in nonblocking mode under a three-second deadline and enforces an 8 KiB response limit during the read. It waits for EOF and successful exit before decoding, and terminates and reaps the worker if it is still running when collection fails. The worker links the locked vendored libgit2 with SSH and HTTPS disabled. A system Git executable is optional.

Inspection accepts a repository rooted at the registered directory. It verifies linked worktree metadata and its backlink, and checks that libgit2 resolves the expected working directory and metadata paths. It skips submodule contents and rejects config includes, custom attribute or ignore file paths, linked metadata it cannot verify, and alternate object stores. Ahead and behind compare existing local refs and may reflect a stale upstream. A file can count as both staged and modified. Snapshots contain counts, branch state and the latest commit hash, subject and timestamp.


### Project details

The lazy `/projects/:projectId` route resolves the stable ID from the shared project registry query. The Overview, Technologies and Git tabs use a URL search parameter, with Overview as the default. Existing per-ID technology and Git caches serve both the compact list and the detail panels. A pending technology IPC request can be reused across navigation. Manual refresh updates the shared result, and an inspection starts only where its data is needed.

The list and details use a shared registration editor. Successful removal clears that project's inspection caches and returns the details view to Projects. Copy path uses the WebView clipboard on a user action. The details route uses the existing registry and inspection permissions.


### Project runtime correlation

Only the active Runtime tab requests a snapshot by registered project ID. The inspection cache can reuse results across tab switches. Manual refresh repeats the inspection. The macOS adapter reuses the process sampler and reads working directories through the kernel. Exact path-component matching assigns each process to the deepest registered root. A no-follow open checks the working directory's device and inode before attribution. The process start time is checked around directory lookup and rechecked after collecting sockets.

The existing socket collector inspects only matched process identities for this view. TCP listeners and bound UDP endpoints require the same PID and start time as a verified process. The runtime scan examines up to 4,096 sampled processes and retains up to 256 matches and 512 endpoints. Socket inspection is capped at 4,096 descriptors per matched process and 16,384 descriptors total. Missing metadata, process churn and limits are surfaced as partial coverage, with separate availability for processes and endpoints. Other platforms return unavailable for this view. CWD-based matching can omit processes started outside a registered project, including executables stored in a project but launched from elsewhere.

Each Runtime inspection takes two CPU counter readings for matched process lifetimes, separated by the existing minimum sampling interval. It computes a percentage from the monotonic elapsed time, without waiting for a global Processes refresh or holding collector locks during the delay. Missing or invalid pairs produce an unavailable value. A valid pair with no CPU time increase produces zero.

### Phase 3.8 verification measurements

Both the Phase 3.7 baseline and the Phase 3.8 ARM64 release produced 5.81 MiB application bundles. The sum of file sizes was 6,096,214 bytes at baseline and 6,096,198 bytes after hardening.

Five calls against the development checkout in a debug native harness had median times of 0.06 ms for discovery, 1.26 ms for technology detection and 222.13 ms for Runtime (including the CPU sampling interval). These timings exclude WebView IPC. The packaged Git worker took a median of 51.3 ms across five direct invocations under a network-deny profile (46.4–512.7 ms), including process startup. The largest response was 331 bytes, and the Git index checksum stayed unchanged.

One ARM64 release launch with no Vite listener and a network-deny profile reached its first on-screen window in 1.32 seconds. Seven post-spawn samples on Overview over an 18-second launch and observation showed 0.0–6.1% parent CPU and 69.8–90.0 MiB parent RSS, with 0.3–35.9% summed CPU and 237.1–299.7 MiB summed RSS including newly appeared WebKit helpers. Summed RSS can double-count shared pages, and helper attribution is based on launch timing. This was a short startup and Overview observation. Full offline UI workflows and long-running resource behavior remain unverified by that observation.

## Phase 4.1 project script discovery

Project Details' Scripts tab shares the per-project technology query, native command, and bounded scan. Both tabs reuse the same response and manual refresh updates both. The scanner reads `package.json` once per visited package and returns string-valued scripts with project-relative working directories. Local lockfiles and valid package manager declarations take precedence over the nearest ancestor's confirmed Node manager evidence. Multiple managers at the same scope are displayed as conflicting. Ancestor evidence does not prove workspace membership.

Recognized Cargo, Python, Go, Composer, Maven, and Gradle project files produce fixed command suggestions separately from manifest declarations. Suggestions do not verify tool installation or test configuration. The first 256 eligible commands in scan order are retained, with each script preview capped at 2,048 UTF-8 bytes and script names at 256 bytes. Oversized entries are skipped and reported as partial results. Existing directory, file, and manifest read budgets still apply.

## Phase 4.2 run profiles

Run profiles are scoped to stable registry IDs and stored in the same versioned, locked, atomically replaced app-data JSON file. Registry version 1 is read without migration writes and upgraded to version 2 on the next successful registry write. Earlier builds that only support version 1 will reject upgraded storage. Profiles retain stable project-local IDs and are capped at 32 per project. An explicit registration removal also removes its profiles in the same transaction. A missing or inaccessible directory leaves profiles intact, with directory status evaluated when listed.

The Run profiles tab offers blank profiles, duplication, and templates sourced from the existing cached inspection. Node templates use package manager evidence and pass the script name as one literal argument. Conflicting or unknown evidence requires a selection. Other suggestions provide fixed executable and argument arrays. The UI previews structured fields and requires review before saving. Configuration does not establish that an executable is installed or trusted.
