# 统一 packages monorepo 与 Vite+ 发布构建

## Goal

将散落于根目录、`apps/`、`packages/`、`release/`、`scripts/` 的产品代码收敛为 `packages/cli` 与 `packages/docs` 两个子包；以根 `vite.config.ts` 统一 Vite+ build 与 pre-commit task；提交前构建当前平台 Rust artifact 并随 Git 提交。

## Background

- 当前根 `package.json` 虽有 `build`，但采用 `build:docs + scripts/assemble-dist.mjs`，缺少根 Vite+ config。
- Rust crate 位于根目录，VitePress 位于 `apps/docs`，release staging、installer、assembler、webserver 分散。
- 用户习惯所有子包置于单一 `packages/`。
- 工作开始前已存在用户删除 `webserver/server.mjs`；本任务不恢复自带 Node server，仅保证生成 `dist/webserver/` 目录。

## Requirements

### R1. 单一 packages 布局

- `packages/cli` 持有 Rust package、`src`、Rust tests、原始流程文档、本地 installer、manual E2E、artifact 与 Rust 打包脚本。
- `packages/docs` 持有 VitePress package、线上 installer 模板、FE 汇装/校验/本地 HTTPS 脚本。
- 删除 `apps/docs`、`packages/cli-release` 及根 `release`、`scripts`、`src`、`tests`、`webserver` 业务目录。
- 根只保留 Cargo/pnpm/Turbo/Vite+ orchestration、仓库文档及生成目录。

### R2. Cargo 与 pnpm workspace

- 根 `Cargo.toml` 改为仅含 `packages/cli` 的 workspace；从根运行既有 Cargo 门禁仍有效。
- 根 `pnpm-workspace.yaml` 只包含 `packages/*`。
- Rust binary 名、crate version、CLI 行为与 release archive 命名不变。

### R3. 根 Vite+ build

- 根新增 `vite.config.ts`，使用 `defineConfig` from `vite-plus`。
- 根 `package.json` 保留明确 `build` 指令，入口为 Vite+ task。
- Vite+ release task 先由 Turbo 构建 `@nlab/docs`，再调用 `packages/docs` 的汇装脚本。
- 汇装脚本从 `packages/cli/artifacts/<Cargo version>` 读取已提交 archive/checksum，写入公司要求的 `dist/static + dist/webserver`；FE build 不调用 Cargo。
- `dist/static/nlab-node-env-init/install.sh` 仍按真实 available platforms 渲染并强制 HTTPS base URL。

### R4. pre-commit artifact

- 采用 Vite+ `.vite-hooks/pre-commit`；安装依赖时由 `vp config --hooks-dir .vite-hooks --no-agent` 安装项目 hook。
- hook 每次提交均执行不可缓存的 Vite+ task：编译当前 OS/arch Rust release、生成 archive/checksum，并 `git add` 精确产物。
- hook 构建失败即阻止提交；不尝试在一台机器生成其他 OS artifact。
- artifact 保持 Git tracked，随源码提交。

### R5. 兼容与安全

- 不新增 npm 分发、JS launcher、CLI subcommand 或业务 flags。
- 不执行 manual/destructive E2E。
- 既有用户删除的 `webserver/server.mjs` 不恢复；`dist/webserver` 为空目录即可。

## Acceptance Criteria

- [x] 根仅有 `packages/cli`、`packages/docs` 两个业务子包，旧分散目录已移除。
- [x] `cargo metadata`、`cargo test --all-targets --all-features` 从根成功。
- [x] `pnpm build` 经 `vite.config.ts` 与 Turbo 构建 docs，并生成规定 `dist` 结构。
- [x] 构建时 PATH 不含 Cargo 仍能生成 `dist`，证明只消费 committed artifact。
- [x] `.vite-hooks/pre-commit` 可构建当前平台并将 archive/checksum加入 index。
- [x] Node release 单测覆盖 artifact/checksum、installer、dist 路径与缺失产物失败。
- [x] README、AGENTS、Trellis spec 均以新路径为准。

## Out of Scope

- 在本机生成非当前平台 artifact。
- 公司平台专属 webserver 实现。
- Docker/manual destructive E2E。
- 改动 Rust CLI 业务流程。
