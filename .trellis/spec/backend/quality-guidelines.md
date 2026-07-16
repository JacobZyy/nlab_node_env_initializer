# Quality Guidelines

## Required gates

```bash
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
./target/release/nlab-node-env-init --help
./target/release/nlab-node-env-init --version
corepack pnpm@10.12.4 install --frozen-lockfile
corepack pnpm@10.12.4 test
corepack pnpm@10.12.4 check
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

- Node files只属于 VitePress/release tooling；无 npm/npx CLI wrapper，默认 Node build 不调用 Cargo。
- No full disk/HOME recursive scan; `.proto` absent from detectors and mutations.
- No current-PATH npm/pnpm command when target manager runtime is required.
- No second global-install retry or global verification gate after cleanup begins.
- No claim that provider uninstall or recursive delete was rolled back.
