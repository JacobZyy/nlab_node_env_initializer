# Directory Structure

```text
Cargo.toml                  # workspace root; only member packages/cli
packages/cli/
├── Cargo.toml
├── src/
│   ├── main.rs             # process exit boundary
│   ├── lib.rs              # argv/TTY bootstrap
│   ├── cli.rs              # exact root/help/version/zz parser
│   ├── app.rs              # mode selection, two confirmations, final report
│   ├── quick_migrate.rs     # project preflight, declarations, install/approval
│   ├── conservative.rs     # exact nvm/fnm matrix execution
│   ├── aggressive.rs       # Vite+ install/configure/globals/cleanup
│   ├── inventory.rs        # manager/runtime/provider/global/reference facts
│   ├── cleanup.rs          # bounded destructive actions
│   ├── nrm.rs              # nrm list/configuration decoder
│   ├── command.rs          # CommandSpec, Runner, SystemRunner
│   ├── platform.rs         # HomePaths, PATH candidates, platform gate
│   ├── fs.rs / shell.rs    # atomic file mutation and pure text transforms
│   └── model.rs            # matrix, URLs, typed facts/outcomes
├── tests/cli.rs            # binary-level root/zz/help/version/usage contracts
├── install.sh              # source-local install path
└── scripts/                # package-release, precommit, manual E2E
packages/docs/              # VitePress/release tooling; not CLI runtime
release/<version>/          # committed archive/checksum staging
vite.config.ts              # Vite+ root release/precommit task boundary
```

## Dependency direction

- `main -> lib -> app -> mode -> inventory/cleanup/shared primitives`。
- `lib -> quick_migrate -> inventory/command/model/shared primitives`；项目迁移只读取 fresh manager facts 并复用 `command.rs` 的 exact manager command，不调用机器初始化 mode 或 cleanup。
- `inventory` 只陈述 fresh facts，不选择 mode、不执行 deletion。
- `cleanup` 只执行已授权 typed target，不读取 prompts/CLI flags。
- 所有 subprocess 都必须走 `Runner`；不接受拼接的 shell command。nvm/fnm exact execution spec 由 `command.rs` 唯一提供，版本/路径以 env 或 argv 传入，`conservative.rs` 与 `quick_migrate.rs` 不得复制实现。
- `model.rs` 是 Node/pnpm matrix 与 registry/mirror 常量的唯一 owner。
- CLI source 不依赖 Node workspace；Node build 只读根 `release`，不读 `target/`、不执行 Cargo，亦不复制 archive 到 `dist`。

## Forbidden

- 通用 `packages/cli/src/commands/` 树、除 exact `zz` 外的项目 workflow、alias、npm/npx/JavaScript launcher。VitePress/release tooling package 不算 CLI 分发入口。
- 通用 transaction engine、journal replay、asset cache、下载队列。
- 从 inventory 或 preview 直接 mutation。
- 对 `.proto` 的任何读取、遍历、写入或删除。
