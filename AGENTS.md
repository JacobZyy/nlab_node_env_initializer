# Project: nlab_node_env_initializer

CLI 工具，用于初始化 node 环境相关管理工具（交互式问答引导）。

## 架构

- 运行时: Node.js 22+ / Bun 兼容
- 语言: TypeScript（strict，ESM-only，verbatimModuleSyntax）
- 构建: tsdown（rolldown 内核）→ 全量 bundle 产物 `dist/index.mjs`，运行时零依赖
- 测试: Vitest，入口 `test/**/*.test.ts`
- Lint: @antfu/eslint-config（含 formatters）
- 包管理: pnpm（registry 指向内网 rcnpm）
- CLI 框架: citty（unjs，基于原生 util.parseArgs）
- 交互: @clack/prompts（引导式 prompt）
- 日志: consola / 终端颜色: picocolors
- 入口: `src/index.ts`（含 shebang，bin 字段指向 `dist/index.mjs`）

## 关键约定

- 依赖一律放 `devDependencies`（tsdown 会 bundle），发布时 `dependencies` 保持为空
- 新增可 bundle 的运行时依赖后，同步更新 `tsdown.config.ts` 的 `deps.onlyBundle`
- 单测入口固定为 `test/index.test.ts`；配置在 `vitest.config.ts`
- 质量门禁命令: `pnpm typecheck` / `pnpm lint:fix` / `pnpm test:run`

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
