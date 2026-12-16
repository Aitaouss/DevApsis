# DevApsis — Engineering roadmap

Version 1.0 draft. Each phase ends with evidence, test results, known limitations and owner approval before moving on. No time estimates or commitments until environment setup and technical spikes are complete.

| Phase | Deliverable | Exit gate |
|---|---|---|
| 0 | Product and architecture baseline | Owner approves scope, safety policy, stack and naming limitations; repository initialized only after approval |
| 1 | Desktop foundation implemented | macOS desktop shell, navigation, theme, and local preferences |
| 2 | System Intelligence implemented, pending technical lead gate | Live CPU/RAM, bounded history, per-volume storage, processes, TCP listeners and UDP bindings, reliable route-scoped monitoring, and local verification |
| 3 | Project Intelligence complete and approved | Registration, deduplication and bounded directory discovery implemented. Language, framework and package manager detection implemented. Project details include technology, local Git and macOS runtime correlation views. Declared runtime versions remain planned. |
| 4 | Read-only script discovery and configurable run profiles approved. Managed commands and logs planned. | Explicit command trust, launch/stop/restart, live bounded logs, graceful stop and stale identity tests |
| 5 | Doctor (planned) | Initial rule set with evidence, unknown states and safe guidance; seeded collision, missing runtime and missing config scenarios pass |
| 6 | Beta hardening (planned) | Integration tests, security review, accessibility, benchmarks, packaging, documentation and voluntary feedback from external testers |
| 7 | Public beta (planned) | Owner approves release; clean-machine install verified; unsigned/signing limitation documented; release checksums and sponsorship link verified |

## Phase 3.8 quality checkpoint

- The Overview route split reduced the entry from 517.21 kB to 493.20 kB and cleared Vite's warning with the original threshold.
- Local verification covers bounded Git worker behavior, inspection cache reuse and invalidation, offline project queries, and the optimized macOS ARM64 build. Phase 3.7 hosted CI passed. The product owner approved Phase 3 after all ten manual checks passed in the packaged macOS application, including offline operation.
- Remaining release verification includes hosted CI for the Phase 3.8 checkpoint, dedicated accessibility coverage, longer profiling across routes, and clean-machine installation on declared supported macOS versions. The local package was unsigned and unnotarized.

## Phase 4.2 checkpoint

- The product owner approved run profiles, command picker and Back navigation, the configuration dialog, and the shared rounded design. All 12 planned manual acceptance checks and global visual checks passed.
- The final frontend build and 36 tests passed. Native verification for this phase remains scoped to the macOS ARM64 development environment. Linux and Windows app behavior and a fresh packaged release build were outside this checkpoint.
- The first successful registry write upgrades version 1 storage to version 2. Older builds that only support version 1 reject upgraded storage. Read-only access leaves version 1 storage unchanged.

## After beta
Prioritize integrations using actual feedback: Docker and Compose, local databases, Git worktrees, environment tools, Ollama, storage analysis, networking, CLI/MCP. Start Linux/Windows adapter work only after a separate compatibility plan. Do not include these in beta release promises.

## Phase 1 implementation checklist
Check macOS version and architecture, Xcode command line tools, Node/pnpm and Rust toolchain. Install missing prerequisites from official instructions only after review. Scaffold Tauri React TypeScript app. Establish the UI shell, theme and platform IPC check. Commit lockfiles and configure quality checks. Run local app and tests, document evidence, request approval.

## Release acceptance
All MUST requirements in REQUIREMENTS.md pass or explicitly block release; no unresolved critical/high security findings; no default telemetry; offline core verified; install tested on declared supported macOS versions/architectures; reproducible documented build instructions and checksums; user guide includes permissions and limitations. Name/trademark and distribution status reviewed. Never mark a gate passed without evidence.
