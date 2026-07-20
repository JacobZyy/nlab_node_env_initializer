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
sh -n packages/cli/install.sh packages/cli/scripts/package-release.sh packages/cli/scripts/precommit.sh packages/docs/release/install.sh.in packages/docs/scripts/serve-release.sh .vite-hooks/pre-commit
git diff --check
```

Do not run Docker/manual E2E or real HOME/provider mutation as a substitute for unit tests in this task.

## Test conventions

- Every nontrivial pure decoder/transform gets module-local `#[cfg(test)]` coverage.
- External command tests use fake `Runner` recording complete `CommandSpec` and assert the required argv/env/order.
- Filesystem tests use `tempfile::TempDir` and explicit `HomePaths`; never read real HOME, proxy or PATH implicitly.
- Integration-style CLI assertions live in `packages/cli/tests/cli.rs`，覆盖 root/zz/help/version/usage 与非 TTY 边界，不执行真实项目安装。
- `zz` 模块测试使用 TempDir project 与 fake `Runner`，覆盖 preflight 零 mutation、三个固定目标的并发/类型/symlink guard、JSON 保真、exact semver、Vite+/nvm/fnm executor 的零/一/多候选、pnpm 版本分支及 provider-specific failure stop；不得调用真实 Vite+/nvm/fnm/pnpm 或读取本机 registry config。
- manager shell 测试覆盖 nvm/fnm × zsh/Fish/bash、managed block 幂等互换、Fish block balance、aggressive removal、原子写与 source hint only-if-changed；只使用 TempDir HOME。
- Test behavior, not line coverage: exact env/argv/order, fresh detect boundary, stop/continue boundary, destructive guard, and exit code.

## Review checklist

- Node files只属于 VitePress/release tooling；无 npm/npx CLI wrapper，默认 Node build 不调用 Cargo。
- No full disk/HOME recursive scan; `.proto` absent from detectors and mutations.
- No current-PATH npm/pnpm command when target manager runtime is required.
- `zz` 项目声明不持有 Vite+ 状态；执行器必须在 mutation 前 fresh 验证 exact pair，manager 路径复用 `command.rs` shared specs。
- No second global-install retry or global verification gate after cleanup begins.
- No claim that provider uninstall or recursive delete was rolled back.
- Exact `zz` 是唯一项目 workflow；其余位置参数、额外参数与业务 flags 仍 exit `2`。
- pnpm 10.1+ approval 继承 TTY 且无 `--all`/`dangerouslyAllowAllBuilds`；pnpm 7/9 不调用 approval，pnpm 10 `<10.1.0` 在 mutation 前拒绝。
