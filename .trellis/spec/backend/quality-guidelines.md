# Quality Guidelines

## Required gates

```bash
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
./target/release/nlab-node-env-init --help
./target/release/nlab-node-env-init --version
sh -n install.sh release/install.sh.in scripts/package-release.sh scripts/serve-release.sh
git diff --check
```

Do not run Docker/manual E2E or real HOME/provider mutation as a substitute for unit tests in this task.

## Test conventions

- Every nontrivial pure decoder/transform gets module-local `#[cfg(test)]` coverage.
- External command tests use fake `Runner` recording complete `CommandSpec` and assert the required argv/env/order.
- Filesystem tests use `tempfile::TempDir` and explicit `HomePaths`; never read real HOME, proxy or PATH implicitly.
- Integration-style CLI assertions live in `tests/cli.rs` and only run help/version/usage paths.
- Test behavior, not line coverage: exact env/argv/order, fresh detect boundary, stop/continue boundary, destructive guard, and exit code.

## Review checklist

- No `.ts`, `package.json`, `pnpm-lock.yaml`, npm/npx wrapper or stale Node build command remains.
- No full disk/HOME recursive scan; `.proto` absent from detectors and mutations.
- No current-PATH npm/pnpm command when target manager runtime is required.
- No second global-install retry or global verification gate after cleanup begins.
- No claim that provider uninstall or recursive delete was rolled back.
