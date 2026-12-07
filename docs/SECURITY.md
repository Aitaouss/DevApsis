# DevApsis — Security and privacy policy

Version 1.0 draft. Applies to design and implementation; not a completed security audit.

## Threat model
Untrusted repositories, malicious manifests and scripts, unsafe IPC calls, symlink/path traversal, PID reuse, secret leakage through logs and exports, compromised dependencies and release artifacts. The app runs with the user's permissions; it is not a sandbox for untrusted project code.

## Mandatory controls
1. Read-only discovery by default. Scan only explicitly approved roots for project files; bound traversal and file sizes; avoid following symlinks outside approved roots. No repository scripts execute during discovery.
2. Minimal Tauri capabilities and restrictive CSP; no remote web content in privileged windows; no generic shell, arbitrary file access or arbitrary command IPC. Validate inputs in Rust independently of UI.
3. Command trust: display executable, arguments, cwd and relevant environment source before approval. Fingerprint command definition and relevant launcher manifests; require renewed approval on changes. A trusted command can still run arbitrary project code; disclose this limitation. Never implicitly invoke a shell; shell-dependent workflows deferred or explicitly designed later.
4. Process control: manage only app-owned runs in beta. Verify identity and ownership before signals; use graceful termination, explicit force escalation, no broad kill-by-name/port. Handle process groups carefully and never assume every child is safely owned.
5. Secrets: never store raw secret values in SQLite, diagnostics or telemetry. Read only approved configuration sources. Avoid displaying full process arguments/environments by default. Logs may contain secrets emitted by user commands; best-effort redaction is not a guarantee. Keep logs in memory by default; sanitized export requires preview and explicit consent.
6. No admin/root requirement for core. Missing permissions are an unknown/partial result; never bypass system protections.
7. No default network telemetry or automatic uploads. Optional update checks and sponsor links are separate, disclosed actions. No remote repair services. Core works offline.
8. Dependency and release integrity: pinned lockfiles, review dependency licenses and vulnerabilities, least-privilege CI, protect signing keys, publish hashes, verify updater signatures if introduced. Never distribute secrets in artifacts.

## Abuse and regression tests
Attempt path escape via symlink; import malicious manifest and verify no execution; tamper with command after approval; inject shell metacharacters in arguments; exercise PID identity mismatch and unrelated listener; test inaccessible process and huge logs; verify secret-like values are absent from diagnostics/exports; inspect IPC permissions; test offline operation. Critical/high unresolved issues block release.

## Vulnerability reporting
Before public beta, enable GitHub private vulnerability reporting or publish a dedicated security contact. Do not post exploit details in public issues before coordinated remediation. Publish supported versions and disclosure process at release. No response-time SLA promised before maintainer approval.
