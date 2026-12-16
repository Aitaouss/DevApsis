# DevApsis — Functional requirements

Version 1.0 draft. MUST = beta release gate; SHOULD = desirable beta improvement; LATER = deferred. No simulated production data.

| ID | Requirement | Acceptance criterion |
|---|---|---|
| SYS-01 | MUST show host CPU, memory and disk usage | Values come from native measurements, include units and timestamp; unavailable values are explicitly marked |
| SYS-02 | MUST enumerate accessible processes | PID, name, start identity where available, CPU and memory; partial access is disclosed |
| SYS-03 | MUST enumerate accessible TCP listeners | Address, port, PID when known; IPv4/IPv6 and wildcard bindings handled; unknown owners labeled |
| PRJ-01 | MUST import user-selected project directories | Canonicalize root, deduplicate, persist across restart; remove registration without deleting files |
| PRJ-02 | MUST detect Node and Python manifests | Show detected evidence, package manager and declared runtime where available; unknown projects supported manually |
| PRJ-03 | MUST associate processes with projects | Use trusted cwd/ancestry/launch metadata; label confidence and unknown ownership; never infer solely from port |
| PRJ-04 | MUST configure commands and expected ports | User reviews executable, arguments, cwd and environment; no automatic execution on import |
| RUN-01 | MUST launch trusted commands | Spawn without implicit shell, capture identity and output; show failures and exit codes |
| RUN-02 | MUST stop and restart managed services | Graceful stop first, explicit escalation; verify process identity; do not kill unrelated processes |
| RUN-03 | MUST inspect external listeners | Show ownership and available evidence; external termination excluded from first beta |
| LOG-01 | MUST stream managed stdout/stderr | Timestamp, service and stream labels; bounded buffer; search and clear; dropped-line count visible |
| DIA-01 | MUST run deterministic checks | Each result has evidence, severity, timestamp, scope, explanation and suggested action |
| DIA-02 | MUST distinguish unknown from failure | Inaccessible or ambiguous evidence produces unknown, not a false assertion |
| DIA-03 | MUST present safe repair guidance | No automatic edits, installations or termination; recheck after user action |
| UI-01 | MUST provide Overview, Projects, Processes, Ports, Logs, Doctor and Settings | Accessible keyboard navigation, light/dark/system themes, loading/error/empty states |
| DATA-01 | MUST persist nonsecret settings | SQLite migrations; no plaintext secrets in database; reset requires confirmation |
| PRIV-01 | MUST run core offline | No account, analytics, paid API or remote dependency for core operations |
| EXP-01 | SHOULD export sanitized diagnostic reports | Preview report; redact paths and secret-bearing data; user chooses destination |

## Phase 2 and 3 implementation status

- **Implemented on macOS Apple silicon.** SYS-01 includes live CPU/RAM, in-memory 60-second charts and mounted volume capacity. SYS-02 includes visible process discovery. SYS-03 and RUN-03 include visible TCP listeners and UDP bindings, with ownership and coverage limits. PRIV-01 applies to these core operations.
- **Partially implemented.** UI-01 includes working Overview, Projects, Processes, Ports and Settings. Logs and Doctor are placeholders. DATA-01 currently applies only to local UI preferences. SQLite is planned.
- **Implemented.** PRJ-01 supports local registration, canonical-path deduplication, search, renaming and confirmed removal. Bounded marker-based discovery adds a preview and optional bulk registration from a user-selected directory.
- **Partially implemented.** PRJ-02 shows bounded language evidence from recognized manifest names, configuration names and source extensions. Framework and package-manager evidence also uses bounded manifest reads and lockfile metadata. Declared runtime versions remain planned.
- **Implemented on macOS.** PRJ-03 associates processes by verified working directory and links endpoints by PID and process start time. The runtime view reports partial coverage.
- **Verification limits.** Automated tests cover offline monitoring and project queries with mocked IPC, registry persistence, bounded discovery, manifest reads, Git inspection and runtime identity. The ARM64 package reached its first window without Vite under a network-deny profile. The product owner confirmed that all ten packaged acceptance checks passed, including offline functionality. Dedicated accessibility coverage and extended release profiling remain to be verified.
- **Planned.** Managed launch and termination (RUN-01 and RUN-02), live logs (LOG), diagnostics (DIA) and sanitized exports (EXP).

## Planned diagnostic rules
- PORT_001: configured TCP endpoint conflicts with a listener, accounting for address/family; existing expected service is not a conflict.
- RUNTIME_001: required executable not found in configured runtime environment.
- RUNTIME_002: discovered version violates a supported declared constraint; unsupported syntax yields unknown.
- DEPS_001: dependency installation evidence missing (advisory only; alternative layouts may be valid).
- DEPS_002: conflicting package-manager evidence (advisory; monorepo scope considered).
- ENV_001: expected variable name missing from explicitly selected configuration source; never expose values; report scope limitations.
- PROCESS_001: managed command exits unexpectedly; show exit status and sanitized evidence.
- SERVICE_001: explicitly configured local TCP service unreachable; does not imply credentials or database health.

## Deferred capabilities
Docker inspection/management, Git worktree isolation, full environment diff, database snapshots, Ollama integration, disk cleanup, service dependency graphs, CLI/MCP, Linux/Windows distribution. These need separate threat models and acceptance criteria.

## Nonfunctional requirements
Use bounded scans, concurrency and log buffers; cancellable refresh and timeouts; no UI freezes during native operations. Initial performance targets on owner machine: overview usable within 3 seconds, refresh within 2 seconds for typical process lists (benchmark and revise if needed). Accessible focus states and meaningful labels; no color-only status. Respect OS permissions and display partial results. Core should operate under standard user privileges.
