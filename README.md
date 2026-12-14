# DevApsis

DevApsis is a local-first desktop utility for inspecting the development machine. It shows system identity, live CPU and memory use, 60-second histories, mounted filesystem capacity, running processes, and visible TCP and UDP bindings.

## Status and platforms

The desktop foundation and read-only System Intelligence features are implemented. Project discovery, managed commands, logs, and Doctor diagnostics are planned. The primary verified platform is macOS on Apple silicon. A Linux process adapter exists without end-to-end platform verification. Windows and Intel macOS builds are not verified.

## Develop locally

Use Xcode Command Line Tools, Node.js 26.13.0, pnpm 11.9.0, and Rust 1.100.1 with Cargo, rustfmt, and Clippy. These are the versions used for verification. On macOS, run `xcode-select --install` if the command line tools are missing.

```sh
cd desktop
pnpm install --frozen-lockfile
pnpm tauri dev
```

The stack is Rust, Tauri 2, sysinfo and Darwin APIs, React, TypeScript, Vite, Tailwind, shadcn/ui, TanStack Query, Zustand, and Recharts.

## Verify

From `desktop/`:

```sh
pnpm build
pnpm test
pnpm tauri build --bundles app
```

From `desktop/src-tauri/`:

```sh
cargo fmt --all -- --check
cargo check --locked
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
```

The port fixture uses ordinary loopback socket permissions. The packaged application under `desktop/src-tauri/target/release/bundle/macos/` is for local verification. Public signing, notarization, and distribution are separate steps.

## Privacy and repository

Monitoring works locally without accounts, paid APIs, telemetry, or external services. Preferences are stored locally. Metric histories and discovery snapshots stay in memory. See [security and disclosure](docs/SECURITY.md) for collection and platform limits.

- `desktop/src/` contains the React application and typed IPC clients.
- `desktop/src-tauri/` contains the native commands, collectors, and permissions.
- `desktop/tests/` contains the frontend tests.
- `docs/` describes the [architecture](docs/ARCHITECTURE.md), [requirements](docs/REQUIREMENTS.md), and [roadmap](docs/ROADMAP.md).
- `branding/` contains the official assets and usage guidelines.

[MIT license](LICENSE)
