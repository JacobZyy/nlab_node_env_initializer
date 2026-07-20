# Project: nlab_node_env_initializer

Rust CLI 与静态文档发布 monorepo；用户交互选择保守 nvm/fnm 或激进 Vite+。

## 架构

- CLI：Rust 2024，最低 Rust 1.85；唯一 native binary `nlab-node-env-init`。
- 文档：Node 24.15.0、pnpm 10.12.4、Turbo 2.10.5、Vite+ 0.2.4、VitePress 1.6.4。
- 包布局：`packages/cli` 为 Rust CLI，`packages/docs` 为 VitePress 与发布汇装；不得在根目录新增平级业务包。
- Rust 构建：根 Cargo workspace 执行 `cargo build --release`；各 target archive 提交到根 `release/<version>`。
- Git hook：`.vite-hooks/pre-commit` 以 `vp staged` 触发根 Vite+ 任务；不配置 staged lint，只编译当前平台 CLI 并暂存 archive/checksum。
- FE 构建：根 `vite.config.ts` 编排 docs build 与 dist assembler；`pnpm build` 只读取已提交 release 以渲染 installer，不得调用 Cargo，亦不得把 archive 复制进 `dist`。
- 最终结构：VitePress 以 `/node_cli_initializer/` 为部署 base；页面、路由、一份 installer 与 `terminal.svg` 置 `dist/webserver`，其中图标固定为 `dist/webserver/img/terminal.svg` 并以 `/node_cli_initializer/img/terminal.svg` 引用；CDN assets canonical 集与另一份 installer 置 `dist/static`，URL 为 `https://s1.zhuanstatic.com/u/node_cli_initializer/static/...`。
- 测试：Rust 模块单测、`packages/cli/tests/cli.rs`、Node `node:test`、local server Python `unittest`；Docker/manual E2E 由用户执行。
- CLI：无参数根命令执行机器初始化；唯一项目入口为 exact `zz`；另保留 `--help/-h`、`--version/-V`，其余位置参数、额外参数与业务 flags 一律拒绝。
- 交互：机器初始化负责 mode/manager 与两次授权；`zz` 负责项目 Node/pnpm 选择、声明预览与本地 build approval。

## 模块边界

```text
packages/
├── cli/
│   ├── scripts/            # 打包、pre-commit 与 manual E2E
│   ├── src/
│   │   ├── main.rs         # exit boundary
│   │   ├── lib.rs          # CLI entry
│   │   ├── cli.rs          # exact root/help/version/zz argv contract
│   │   ├── app.rs          # 交互编排与两次授权
│   │   ├── quick_migrate.rs # zz project preflight/mutation/install flow
│   │   ├── conservative.rs # 固定 matrix 的精确 manager 执行
│   │   ├── aggressive.rs   # Vite+ 四阶段
│   │   ├── inventory.rs    # fresh facts、globals、references
│   │   ├── cleanup.rs      # 安全删除与 provider cleanup
│   │   ├── command.rs      # 唯一外部命令 runner
│   │   ├── fs.rs/shell.rs  # 原子文件修改与纯文本变换
│   │   └── model.rs        # 常量和 typed facts
│   └── tests/
└── docs/
    ├── docs/               # VitePress 中文文档
    ├── release/            # hosted installer 模板
    └── scripts/            # dist 汇装、校验与本地 HTTPS 服务
vite.config.ts              # 根 Vite+ release/precommit 任务
release/                    # 已编译并提交的多平台 release archive
```

依赖只能由编排层指向 mode/inventory/cleanup；inventory 不决定 mode，cleanup 不读取 CLI 选择，外部命令只能经过 `Runner`。

Node 侧 Turbo 只负责任务调度，Vite+ `vp exec` 执行 VitePress；不得全局把 VitePress 的 Vite alias 到 Vite+ core。最终 `dist` 只由 `packages/docs/scripts/assemble-dist.mjs` 写入，并由根 `vite.config.ts` 调用；hosted installer 同字节写入 `dist/webserver/install.sh` 与 `dist/static/install.sh`，archive 只留根 `release/`。

## 安全约定

- 保守模式只复用已有 nvm/fnm；任意 pair 失败即停止，绝不进入 cleanup。
- 保守模式在 pair 全部成功后，为可用 zsh/Fish/bash 原子写入所选 manager 的 `.nvmrc` 自动切换 managed block；仅实际变更的文件在终报给出 `source <file>`，不得尝试修改父 shell。
- 激进模式核心安装/配置失败停止；global 批量失败仍回读一次并可进入 cleanup。
- 清理使用 fresh fact；HOME 外 provider 只走其官方卸载命令。
- recursive delete 需 HOME、无 symlink chain、canonical path、kind marker 四重校验；共享目录不递归删。
- `.proto` 完全不访问。Bun runtime、pnpm 通用 store/cache、generic Homebrew PATH 均保留。
- 清理不可回滚；可逆 shell 文件仅在仍可证明本次内容时恢复，nrm 外部状态不作字节级回滚。
- `zz` 首次确认前必须完成 JSON/semver、文件类型与链接目标预检且零 mutation；CLI 直接操作仅限当前项目根的 `.nvmrc`、`.node-version`、`package.json`，文件更新须原子替换并防止并发覆盖。
- `zz` 在项目 mutation 前 fresh 验证可用执行器：canonical Vite+，或已提供所选 exact Node/pnpm pair 的 nvm/fnm；唯一候选直取，多候选交互选择，无候选零 mutation 失败。Vite+ 走 `vp`，nvm/fnm 经共享 exact manager command 直调 `pnpm`；安装、授权与 frozen 复验全部经过 `Runner`。pnpm 10.1+ 的 build approval 必须由本机 TTY 逐项决定，pnpm 10 中低于稳定版 10.1.0 的版本在 mutation 前拒绝，禁止 `--all` 与 `dangerouslyAllowAllBuilds` 默认放行。package manager 生成的 policy/lockfile 由项目 Git 管理，不宣称自动回滚。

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

安装与发布见 `README.md`。Node package 只可服务 docs/release tooling；除 exact `zz` 外不得新增项目 workflow、alias、npm 分发、兼容 launcher 或非交互业务 flags。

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
