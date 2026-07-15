# Project: nlab_node_env_initializer

单根命令 CLI，用于统一初始化 Node/pnpm 工具链；用户明确选择保守 nvm/fnm 或激进 Vite+ 方案。

## 架构

- 运行时: Node.js 22+ / Bun 兼容
- 语言: TypeScript（strict，ESM-only，verbatimModuleSyntax）
- 构建: tsdown（rolldown 内核）→ 全量 bundle 产物 `dist/index.mjs`，运行时零依赖
- 测试: Vitest，入口 `test/**/*.test.ts`；Docker E2E: `test/docker-e2e.sh`
- Lint: @antfu/eslint-config（含 formatters）
- 包管理: pnpm（registry 指向内网 rcnpm）
- CLI 框架: citty（只定义根命令 `run()`，无 subcommand）
- 交互: @clack/prompts（mode/provider/cleanup 明确选择）
- 日志: consola / 终端颜色: picocolors
- 入口: `src/index.ts`（含 shebang，bin 字段指向 `dist/index.mjs`）

## 模块组织

```
src/
├── index.ts          # 唯一根命令 flags + run；拒绝所有位置参数/旧入口
├── app.ts            # network→snapshot→choice→plan→execute→report composition root
├── types.ts          # snapshot/asset/plan/journal/migration/report contracts
├── constants.ts      # 五组 matrix、锁定版本、官方 digest、source 与 phase
└── lib/
    ├── network/      # proxy/probe/prefetch/checksum/package consumer gate/cache
    ├── managers/     # nvm/fnm adapters、Vite+ installer、legacy manager inventory
    ├── plans/        # conservative/aggressive preview、transaction、runtime
    ├── migration/    # globals inventory/dedupe/reference/wrapper/cleanup
    └── transaction/  # backup/atomic file/journal/execute/rollback
```

## 安装策略

- **保守**: 复用单一 nvm/fnm；没有 manager 时安装锁定 fnm；只处理五组 matrix；Corepack active pair 用 Corepack，否则用目标 Node npm global。
- **激进**: 先盘点全部旧 Node/global CLI，再安装锁定 Vite+ 0.2.4；Node archive 走 npmmirror，package 走 zz；global CLI 固定 Current Node runtime。legacy proto 仅只读盘点并脱离 PATH，`.proto` 不自动删除。
- **资产门禁**: required curl/checksum、npm/Corepack/Bun/Vite+ consumer 全部验证后才能 backup/mutation；不提供强制绕过。
- **nrm**: 两模式均补齐 zz/taobao；首次 best-effort 选择 zz，失败不阻断；已有 current 永不纠正。
- **清理**: 只允许主流程 verified 后、独立授权删除 HOME 直下 `.nvm`/`.fnm`；`--yes` 不授权。

## 关键约定

- 依赖一律放 `devDependencies`（tsdown 会 bundle），发布时 `dependencies` 保持为空
- 新增可 bundle 的运行时依赖后，同步验证 `tsdown.config.ts` 的 `deps.onlyBundle` 与单 bundle 输出
- 单测一个 lib 模块一个 test 文件（`test/<unit>.test.ts`）；配置在 `vitest.config.ts`
- 质量门禁命令: `pnpm typecheck` / `pnpm lint:fix` / `pnpm test:run` / `pnpm build` / `./test/docker-e2e.sh`
- **禁止**新增任何 subcommand、alias 或旧入口兼容副作用；根命令只定义 `run()`。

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
