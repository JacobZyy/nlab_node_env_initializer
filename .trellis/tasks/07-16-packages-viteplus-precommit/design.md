# Design：packages 单目录、Vite+ build 与 pre-commit artifact

## 1. 最终目录

```text
packages/
├── cli/
│   ├── Cargo.toml
│   ├── src/
│   ├── tests/
│   ├── docs/
│   ├── install.sh
│   ├── scripts/
│   │   ├── package-release.sh
│   │   ├── precommit.sh
│   │   └── manual-e2e/
│   └── artifacts/<version>/
└── docs/
    ├── package.json
    ├── docs/
    ├── release/install.sh.in
    └── scripts/
        ├── assemble-dist.mjs
        ├── release-lib.mjs
        ├── release-lib.test.mjs
        ├── verify-dist.mjs
        ├── serve-release.sh
        └── serve-release.py
```

根保留 `Cargo.toml` workspace、`Cargo.lock`、`package.json`、`pnpm-workspace.yaml`、`turbo.json`、`vite.config.ts`、README/AGENTS/Trellis。

## 2. Build 数据流

```text
pnpm build
  -> vp run release
  -> vite.config.ts run.tasks.release
  -> turbo run build --filter=@nlab/docs
  -> VitePress output: packages/docs/docs/.vitepress/dist
  -> node packages/docs/scripts/assemble-dist.mjs
  -> validate packages/cli/artifacts/<version>
  -> dist/static + dist/webserver
```

根 config 只编排；复制、checksum 与 installer 验证仍由可单测的 Node stdlib helper 完成。VitePress 不是普通 Vite app，不以 dummy Vite entry 或 build plugin 强行包裹。

`dist/webserver` 只创建目录；用户已删除自带 Node server，公司专属内容可在部署系统后续注入。

## 3. pre-commit 数据流

```text
git commit
  -> .vite-hooks/_/pre-commit shim
  -> .vite-hooks/pre-commit
  -> vp staged
  -> vite.config.ts staged task: vp run precommit-cli
  -> packages/cli/scripts/precommit.sh
  -> package-release.sh <current platform>
  -> git add exact archive + checksum
  -> commit includes generated files
```

- `prepare` 运行 `vp config --hooks-dir .vite-hooks --no-agent`，生成未提交 shim 并设置 local `core.hooksPath`。
- tracked hook 调用 Vite+ 必需的 `vp staged`；`staged` 配置只转发到 `precommit-cli`，不恢复 staged lint。task `cache: false`，确保每次提交执行。
- `precommit.sh` 不接受任意输出路径，只暂存固定 `packages/cli/artifacts/<version>` 下当前平台二文件。

## 4. Workspace 边界

- Cargo root 为 virtual workspace；唯一 member 为 `packages/cli`，故根 Cargo 命令保持可用。
- pnpm workspace 为 `packages/*`；`packages/cli` 无 `package.json`，pnpm 会忽略其 Rust 文件，仅 `packages/docs` 是 Node 子包。
- Turbo 只负责 `@nlab/docs` dev/build/preview；release assembly 由根 Vite+ task串行执行。

## 5. 迁移与回退

- 采用路径迁移，不改 Rust module API 或 CLI 行为。
- 先移动文件并修路径，后验证 Cargo、Node build 与 hook。
- 回退由 Git 恢复本任务提交；artifact 为可重建文件。
- 非当前平台 artifact 原样迁移；本任务只重建当前平台。
