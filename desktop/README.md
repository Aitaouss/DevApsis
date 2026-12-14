# DevApsis desktop

Run these commands from this directory on the verified macOS Apple silicon platform. See the [repository README](../README.md) for prerequisites and supported scope.

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
pnpm build
pnpm test
pnpm tauri build --bundles app
```

The Vite development server uses port 1420. The packaged build uses bundled assets and is written to `src-tauri/target/release/bundle/macos/DevApsis.app`.

From `src-tauri/`, run `cargo fmt --all -- --check`, `cargo check --locked`, `cargo test --locked`, and `cargo clippy --locked --all-targets -- -D warnings`. The native port test needs access to ordinary loopback sockets. Frontend tests use Node’s built-in runner and its TypeScript support.
