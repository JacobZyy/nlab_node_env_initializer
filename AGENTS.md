# Project: nlab_node_env_initializer

Rust CLI 与静态文档发布 monorepo；用户交互选择保守 nvm/fnm 或激进 Vite+。

## 架构

- CLI：Rust 2024，最低 Rust 1.85；唯一 native binary `nlab-node-env-init`。
- 文档：Node 24.15.0、pnpm 10.12.4、Turbo 2.10.5、Vite+ 0.2.4、VitePress 1.6.4。
- 交付：唯一 native binary `nlab-node-env-init`；不保留 npm/npx/JS launcher。
- Rust 构建：`cargo build --release`；各 target archive 预置于 `packages/cli-release/artifacts/<version>`。
- FE 构建：`pnpm build` 仅消费预编译 artifact，产出 `dist/static + dist/webserver`，不得调用 Cargo。
- 测试：Rust 模块单测、`tests/cli.rs`、Node `node:test`；Docker/manual E2E 由用户执行。
- CLI：仅根命令、`--help/-h`、`--version/-V`；业务参数一律不接受。
- 交互：模式/manager 选择、首次计划确认、fresh cleanup 确认。

## 模块边界

```text
src/
├── main.rs           # exit boundary
├── lib.rs            # CLI entry
├── app.rs            # 交互编排与两次授权
├── conservative.rs   # 固定 matrix 的精确 manager 执行
├── aggressive.rs     # Vite+ 四阶段
├── inventory.rs      # fresh facts、globals、references
├── cleanup.rs        # 安全删除与 provider cleanup
├── command.rs        # 唯一外部命令 runner
├── fs.rs / shell.rs  # 原子文件修改与纯文本变换
└── model.rs          # 常量和 typed facts
apps/docs/            # VitePress 中文文档
packages/cli-release/ # Rust artifact staging；无 JS launcher
scripts/release-lib.mjs / assemble-dist.mjs
webserver/server.mjs  # Node stdlib static server
```

依赖只能由编排层指向 mode/inventory/cleanup；inventory 不决定 mode，cleanup 不读取 CLI 选择，外部命令只能经过 `Runner`。

Node 侧 Turbo 只负责任务调度，Vite+ `vp exec` 执行 VitePress；不得全局把 VitePress 的 Vite alias 到 Vite+ core。最终 `dist` 只由根 assembler 写入。

## 安全约定

- 保守模式只复用已有 nvm/fnm；任意 pair 失败即停止，绝不进入 cleanup。
- 激进模式核心安装/配置失败停止；global 批量失败仍回读一次并可进入 cleanup。
- 清理使用 fresh fact；HOME 外 provider 只走其官方卸载命令。
- recursive delete 需 HOME、无 symlink chain、canonical path、kind marker 四重校验；共享目录不递归删。
- `.proto` 完全不访问。Bun runtime、pnpm 通用 store/cache、generic Homebrew PATH 均保留。
- 清理不可回滚；可逆 shell 文件仅在仍可证明本次内容时恢复，nrm 外部状态不作字节级回滚。

## 开发门禁

```bash
corepack pnpm@10.12.4 install --frozen-lockfile
corepack pnpm@10.12.4 test
corepack pnpm@10.12.4 check
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
```

安装与发布见 `README.md`。Node package 只可服务 docs/release tooling；不得新增 npm 分发、subcommand、兼容 launcher 或非交互业务 flags。

<!-- TRELLIS:START -->
# Trellis Instructions

These instructions are for AI assistants working in this project.

This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:

- `.trellis/workflow.md` — development phases, when to create tasks, skill routing
- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.trellis/workspace/` — per-developer journals and session traces
- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Trellis skills
- `.codex/agents/` — optional custom subagents

Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.

<!-- TRELLIS:END -->
