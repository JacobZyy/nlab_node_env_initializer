# Fish fnm maximal 实机判定

输入：用户先执行 `scripts/manual-e2e/setup-fish-fnm-maximal.sh`，再运行本地 installer 与 Rust CLI；两次 cleanup 确认均为 Yes。CLI 自报 exit 0 / 结果完成。

## 正确部分

- Vite+ 0.2.4、default Node 24.18.0、pnpm 11.13.0、nrm taobao registry 均可用。
- `cowsay@1.6.0`、`typescript@5.9.3`、`zx@8.3.0` 已在 Vite+ readback。
- Homebrew fnm、fnm data root、multishell root 已删除。
- Fish 与 zsh syntax 均通过；Proto 与 Bun runtime 保留。
- LaunchAgent/runtime fixture 被 report-only，未擅改。

## 不符合 oracle

1. maximal 应有六个 registry candidates：`cowsay@1.6.0`、`eslint@9.10.0`、`is-docker@3.0.0`、`prettier@3.4.2`、`typescript@5.9.3`、`zx@8.3.0`。日志仅有 cowsay/typescript/zx。
2. `nlab-local-only@1.0.0` 应列 local-file unreconstructable，日志未见。
3. `~/.bun/install/global` 仍有 cowsay/eslint/is-docker/nrm/typescript；未参与完整迁移或 cleanup。
4. fixture PNPM_HOME 的 `global`、`pnpm`、`pnpx` 仍存；旧 provider 未收敛。
5. Fish stale-PATH filter 对 `fnm_multishells` 只做移除，不消费旧 runtime，却被列 Uncertain。
6. upstream Vite+ loader 与 CLI managed block 并存；zshrc 另遗留空 `case/esac` pnpm block。

## 代码原因

- `npm_globals` 直接执行 absolute npm shim；其 `#!/usr/bin/env node` 可命中 Vite+ ambient Node，令多个 fnm runtime 重复盘到同一 global set。须显式绑定 runtime bin/PATH 或用该 runtime Node 执行 npm CLI。
- `read_bun_global_packages` 将显式 `BUN_INSTALL=$HOME/.bun` 直接拼 `global/node_modules`，误读 `$HOME/.bun/global/node_modules`；实际为 `$HOME/.bun/install/global/node_modules`。
- pnpm provider dedupe 使用 canonical/realpath key；PNPM_HOME symlink 与 fnm Corepack target 相同后，独立 launcher identity 被吞，故无 `RemovePnpmHome` target。
- reference classifier 将含 `fnm_multishells` 字样的动态过滤逻辑一概判 Uncertain，未识别 negative/filter-only semantics。
- shell upsert 仅去除 CLI marker，不去除 upstream `# Vite+ bin` loader；POSIX cleanup 仍逐行删除 PNPM_HOME。

结论：此 run 为 false success；不得作为 task 完成依据。
