# DevApsis security and privacy

## Current boundaries

DevApsis runs read-only monitoring locally with standard user privileges. Normal monitoring requires no accounts, paid APIs, external services, telemetry, or transmission of monitoring data. Theme and sidebar preferences are stored locally. Process and port snapshots and CPU and RAM histories are held in memory.

The macOS process collector maps fixed-size BSD and task metadata. It does not request environment variables, full command lines, process memory contents, or executable paths. The socket collector reads local descriptor and endpoint metadata. It does not capture packets or read payloads. Permission failures and races can limit discovery. An endpoint owner can be unknown, and a local bind does not establish external reachability. macOS Apple silicon is the verified platform. The Linux process adapter and other build targets have not received end-to-end platform verification.

## WebView boundary

The local `main` window receives `allow-monitoring` for seven explicit monitoring commands and `allow-project-registry` for thirteen project commands. The Rust picker confirms user-selected directories. The WebView receives no generic dialog or filesystem grants. Project records stay in the per-user application data directory. There are no default core plugin grants, opener grants, remote origins, or generic execution commands. The application manifest enforces custom command permissions. The Rust code still owns the inputs, collection scope, and result validation.

Production CSP starts at `default-src 'none'`. Scripts, styles, and fonts come from the packaged origin. Images also permit embedded data URLs for bundled UI assets. Connection sources are limited to Tauri's IPC transports, `ipc:` and `http://ipc.localhost`. Framing, objects, base URL overrides, and form submission are disabled. The theme bootstrap is a bundled local script, and chart styling uses bundled CSS variables. The separate development policy permits Vite's inline React Refresh script, injected styles, and loopback HMR. These exceptions are for the local development server. See [Tauri's CSP documentation](https://tauri.app/security/csp/).

## Phase 2 dependency review

The December 13, 2026 pnpm audit returned no advisories for the locked JavaScript dependency tree. An OSV query of the locked crates.io versions returned [RUSTSEC-2026-0543](https://rustsec.org/advisories/RUSTSEC-2026-0543.html) for `chrono` 0.4.45. This is an informational maintenance notice with no patched version. The dependency is in the cross-platform lockfile but is absent from the verified Apple silicon Cargo graph. Recheck applicability when expanding verified platform support.

The Phase 3.8 audit returned zero advisories from pnpm across 359 dependency entries and zero OSV matches across 395 locked crates.io package versions, including `git2` 0.21.0 and `libgit2-sys` 0.18.8+1.9.7. The packaged build explicitly vendors the locked libgit2 1.9.7 source so a system installation cannot change the version under review. These results reflect the queried advisory databases at verification time. The prior `chrono` maintenance notice remains recorded above. See the [libgit2 1.9.7 release](https://github.com/libgit2/libgit2/releases/tag/v1.9.7).

## Reporting a vulnerability

Use the repository’s [Security tab](https://github.com/Aitaouss/DevApsis/security) to report privately if GitHub private vulnerability reporting is available. If it is unavailable, open an issue asking maintainers for a private reporting channel and withhold sensitive details. Include the affected commit or version, platform, and impact in the private report. Share sanitized evidence and omit credentials, local runtime data, and personal information. A public release disclosure process and response SLA remain to be established.

Project discovery inspects directory entries and marker metadata only within the chosen root. Descriptor-relative opens reject symlinks, including entries swapped before opening. The scan never opens manifest contents or runs project commands. Bulk registration requires an explicit selection from the in-memory preview and writes only to the local registry.

Technology detection accepts a registry ID only. It reads directory metadata within the registered root, skips symlinks and opens only the explicitly allowlisted manifests described in the architecture. Descriptor-relative file opens reject symlinks and non-regular files. Manifest reads are size- and count-limited. The scanner does not load environment files, follow requirements includes, execute scripts or resolve XML external entities. Scan results stay in memory and carry no source or manifest contents.

Git inspection uses local libgit2 read APIs inside a bounded worker with a cleared environment and isolated global config lookup. SSH and HTTPS support are disabled. It does not invoke shell commands, Git hooks, external filters or filesystem monitors. The worker returns no remote configuration, file paths, file contents or author metadata. The index refresh write flag remains disabled. The parent enforces the output cap and deadline while reading the worker response and reaps the child on failure. In a packaged verification run the worker completed with network access denied and the Git index checksum stayed unchanged. The network-deny profile was applied by the verification harness.

Project runtime inspection keeps working-directory paths in Rust. It reads only process identity, working-directory and resource metadata plus socket records for verified matches. The frontend receives the matching process names, identities and metrics, associated local endpoint metadata and coverage. The correlation command has no network or process-control capability.

Phase 4.1 script discovery uses the same registered-project authorization, no-follow opens, and manifest limits as technology detection. Script names, package names, and previews are untrusted text rendered by React. The application does not evaluate previews or interpret markup, and suppresses script values containing unsafe control or bidirectional override characters. It does not look up referenced variables or files. Previews can show literals already present in a manifest. Neither declared scripts nor fixed suggestions can be executed from the Scripts tab.

Run profiles are configuration only. Three explicit main-window IPC commands list, save, and remove profiles for registered projects. Save validates field sizes, argument counts, and the relative working directory. On macOS and Linux, native descriptor-relative opens reject symlink components without following them. Other platforms cannot save a configuration until safe validation is supported. The configuration stores literal arguments in local app data and has no secret or environment fields. No executable is resolved or launched, and project files are untouched.
