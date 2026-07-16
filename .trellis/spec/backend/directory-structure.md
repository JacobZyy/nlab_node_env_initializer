# Directory Structure

```text
src/
├── main.rs           # process exit boundary
├── lib.rs            # argv/TTY bootstrap
├── app.rs            # mode selection, two confirmations, final report
├── conservative.rs   # exact nvm/fnm matrix execution
├── aggressive.rs     # Vite+ install/configure/globals/cleanup
├── inventory.rs      # manager/runtime/provider/global/reference facts
├── cleanup.rs        # bounded destructive actions
├── nrm.rs            # nrm list/configuration decoder
├── command.rs        # CommandSpec, Runner, SystemRunner
├── platform.rs       # HomePaths, PATH candidates, platform gate
├── fs.rs / shell.rs  # atomic file mutation and pure text transforms
└── model.rs          # matrix, URLs, typed facts/outcomes
tests/cli.rs          # binary-level help/version/usage contracts
install.sh            # source-local install path
release/install.sh.in # hosted installer template
scripts/package-release.sh / serve-release.sh
apps/docs/                  # VitePress docs；不属于 CLI runtime
packages/cli-release/       # prebuilt archive/checksum staging
scripts/release-lib.mjs     # Node-only dist boundary
webserver/server.mjs        # final FE static server
```

## Dependency direction

- `main -> lib -> app -> mode -> inventory/cleanup/shared primitives`。
- `inventory` 只陈述 fresh facts，不选择 mode、不执行 deletion。
- `cleanup` 只执行已授权 typed target，不读取 prompts/CLI flags。
- 所有 subprocess 都必须走 `Runner`；不接受拼接的 shell command。nvm 仅可使用固定 bash script，版本/路径以 env 或 argv 传入。
- `model.rs` 是 Node/pnpm matrix 与 registry/mirror 常量的唯一 owner。
- CLI source 不依赖 Node workspace；Node build 不读 `target/`、不执行 Cargo。

## Forbidden

- `src/commands/`、subcommand、alias、npm/npx/JavaScript launcher。VitePress/release tooling package 不算 CLI 分发入口。
- 通用 transaction engine、journal replay、asset cache、下载队列。
- 从 inventory 或 preview 直接 mutation。
- 对 `.proto` 的任何读取、遍历、写入或删除。
