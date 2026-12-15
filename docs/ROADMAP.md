# DevApsis — Engineering roadmap

Version 1.0 draft. Each phase ends with evidence, test results, known limitations and owner approval before moving on. No time estimates or commitments until environment setup and technical spikes are complete.

| Phase | Deliverable | Exit gate |
|---|---|---|
| 0 | Product and architecture baseline | Owner approves scope, safety policy, stack and naming limitations; repository initialized only after approval |
| 1 | Desktop foundation implemented | macOS desktop shell, navigation, theme, and local preferences |
| 2 | System Intelligence implemented, pending technical lead gate | Live CPU/RAM, bounded history, per-volume storage, processes, TCP listeners and UDP bindings, reliable route-scoped monitoring, and local verification |
| 3 | Project intelligence (registration, discovery, stack detection and Git inspection implemented) | Registration, deduplication and bounded directory discovery implemented. Language, framework and package manager detection implemented. Local Git status and divergence are available on Projects. Declared runtime versions and process association remain planned. |
| 4 | Managed commands and logs (planned) | Explicit command trust, launch/stop/restart, live bounded logs, graceful stop and stale identity tests |
| 5 | Doctor (planned) | Initial rule set with evidence, unknown states and safe guidance; seeded collision, missing runtime and missing config scenarios pass |
| 6 | Beta hardening (planned) | Integration tests, security review, accessibility, benchmarks, packaging, documentation and voluntary feedback from external testers |
| 7 | Public beta (planned) | Owner approves release; clean-machine install verified; unsigned/signing limitation documented; release checksums and sponsorship link verified |

## Phase 3.8 follow-up

- Investigate Vite's chunk-size warning for the 513.11 kB frontend entry bundle (165.55 kB gzip), recorded at the Phase 3.4 checkpoint. Keep the warning enabled while addressing the bundle size.

## After beta
Prioritize integrations using actual feedback: Docker and Compose, local databases, Git worktrees, environment tools, Ollama, storage analysis, networking, CLI/MCP. Start Linux/Windows adapter work only after a separate compatibility plan. Do not include these in beta release promises.

## Phase 1 implementation checklist
Check macOS version and architecture, Xcode command line tools, Node/pnpm and Rust toolchain. Install missing prerequisites from official instructions only after review. Scaffold Tauri React TypeScript app. Establish the UI shell, theme and platform IPC check. Commit lockfiles and configure quality checks. Run local app and tests, document evidence, request approval.

## Release acceptance
All MUST requirements in REQUIREMENTS.md pass or explicitly block release; no unresolved critical/high security findings; no default telemetry; offline core verified; install tested on declared supported macOS versions/architectures; reproducible documented build instructions and checksums; user guide includes permissions and limitations. Name/trademark and distribution status reviewed. Never mark a gate passed without evidence.
