# DevApsis — Product vision

Version 1.0 draft

**Current implementation.** The desktop shell and local, read-only system, process, and endpoint monitoring are implemented. The project and command workflows below describe planned product direction.

## Mission
Give software engineers one local command center to discover, diagnose and safely control their development environments.

**Positioning:** Your development environment. Under control.

## Audience and jobs to be done
- Individual full-stack developers running several repositories and services.
- Developers learning unfamiliar runtimes or troubleshooting local setup.
- Later: engineers coordinating multiple coding agents and isolated workspaces.

When switching projects, I want to know what is running, which ports are occupied and why an application will not start, without searching multiple terminals or exposing secrets.

## Product principles
Free forever; voluntary sponsorship; open source under the MIT license; offline core; no account, mandatory cloud, paid API or default telemetry. No destructive automatic fixes. Integrate with existing infrastructure rather than replace it.

## First public beta
macOS-first desktop app: machine overview, explicitly imported projects, process and listening-port discovery, evidence-based project association, trusted command execution, live logs and deterministic diagnostics. Linux and Windows are later targets, not launch promises.

First user journey: import a repository, see its detected framework and running processes, configure a development command and expected port, diagnose a collision, review the owning process, and resolve the issue with explicit approval.

## Differentiation hypothesis
A project-aware diagnostic engine connecting runtime requirements, process identity, port ownership and configuration evidence. Basic process management alone is not a moat. Existing tools such as localhost, LocalDeck and mise warrant hands-on comparison before public positioning. No claim of a unique or untapped market is established.

## Non-goals for beta
Cloud sync, remote machine control, full Docker GUI, database administration, AI agents, automatic repair, system-wide cleanup, reverse proxy, plugin marketplace and general-purpose IDE.

## Validation
Dogfood on StackForge and other local projects; test with at least five external developers before declaring product-market fit. Proposed targets: import-to-first-use under five minutes; at least 4/5 testers independently identify a deliberately seeded port conflict; zero destructive operations without approval. Record qualitative feedback; do not claim retention or donation conversion until measured. No mandatory analytics; use voluntary feedback.

## Distribution and funding
GitHub Releases and a static landing page. Proposed URL: devapsis.aitaouss.me. GitHub Sponsors subject to enrollment and eligibility; no donation gates or nagging. Initial development budget $0, excluding existing equipment and internet. Unsigned/ad-hoc macOS builds may show Gatekeeper warnings; signed/notarized distribution may require paid membership. Do not instruct users to disable Gatekeeper globally.

## Branding status
DevApsis is the working name. User-provided checks found zero GitHub repository search matches, npm 404, and no .com/.io registration records on December 4, 2026. .dev, crates.io and trademark checks remain inconclusive/unverified. Recheck before launch. Proposed bundle ID me.aitaouss.devapsis; repository Aitaouss/DevApsis. No domains or accounts have been registered by this work.
