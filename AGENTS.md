# Project: nlab_node_env_initializer

CLI 工具，用于初始化 node 环境管理工具链：bun / fnm / corepack / nrm（子命令式，交互问答引导）。

## 架构

- 运行时: Node.js 22+ / Bun 兼容
- 语言: TypeScript（strict，ESM-only，verbatimModuleSyntax）
- 构建: tsdown（rolldown 内核）→ 全量 bundle 产物 `dist/index.mjs`，运行时零依赖
- 测试: Vitest，入口 `test/**/*.test.ts`；Docker E2E: `test/docker-e2e.sh`
- Lint: @antfu/eslint-config（含 formatters）
- 包管理: pnpm（registry 指向内网 rcnpm）
- CLI 框架: citty（unjs，subCommands 模式）
- 交互: @clack/prompts（confirm 引导）
- 日志: consola / 终端颜色: picocolors
- 入口: `src/index.ts`（含 shebang，bin 字段指向 `dist/index.mjs`）

## 模块组织

```
src/
├── index.ts          # 入口：5 subcommands (bun/fnm/corepack/nrm/all) + 全局 flags (yes/registry/verbose)
├── types.ts          # 共享类型 (InstallMethod/ToolName/CliContext/DetectionResult...)
├── constants.ts      # NRM_REGISTRIES/TOOL_BIN_PATHS/SHELL_RC_MAP/BUN_ACCEPTABLE_METHODS...
├── commands/         # 子命令 (citty defineCommand，各自探测+换装+安装+shell配置)
│   ├── bun.ts / fnm.ts / corepack.ts / nrm.ts / all.ts
└── lib/              # 共享库 (run/detect/shell/install/uninstall/nvm/failure/confirm)
```

## 安装策略

- **bun**: 官方脚本 `curl -fsSL https://bun.sh/install | bash`（装到 `~/.bun/bin/bun`）
- **fnm**: 官方脚本 `curl -fsSL https://fnm.vercel.app/install | bash -s -- --install-dir ~/.fnm/bin --skip-shell`
- **corepack/nrm**: `bun add -g`（通过 bun 全局安装）
- **换装**: bun 已装 via binary/brew/cargo → 跳过；corepack node-bundled → 不卸，直接 bun add -g 覆盖（PATH 遮蔽）
- **nrm 源**: 预置 8 源（npm/yarn/tencent/cnpm/taobao/npmMirror/huawei/zz），默认 taobao（=registry.npmmirror.com）

## 关键约定

- 依赖一律放 `devDependencies`（tsdown 会 bundle），发布时 `dependencies` 保持为空
- 新增可 bundle 的运行时依赖后，同步更新 `tsdown.config.ts` 的 `deps.onlyBundle`
- 单测一个 lib 模块一个 test 文件（`test/<unit>.test.ts`）；配置在 `vitest.config.ts`
- 质量门禁命令: `pnpm typecheck` / `pnpm lint:fix` / `pnpm test:run`
- **禁止**在 main command 同时定义 `subCommands` + `run()`（citty v0.2.2 双执行 bug）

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
