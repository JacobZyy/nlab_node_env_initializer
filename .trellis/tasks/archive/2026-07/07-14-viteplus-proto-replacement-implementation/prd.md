# 实现 Vite+ 替换 proto

> 本任务落实父任务 `07-14-viteplus-replaces-proto` 已确认方案。用户已明确授权开始实现，并自行执行 Docker E2E。

## Goal

把激进模式的目标 manager、global provider、资产门禁、shell 入口、执行计划和报告从 proto 全部替换为 Vite+ 0.2.4，同时保留现有 proto 的只读盘点与安全脱离能力。

## Requirements

### 目标架构

- 激进模式只安装并配置 Vite+，不得安装 proto/plugin、写 `.prototools` 或新增 proto 运行时配置。
- Vite+ 使用精确锁定版本与平台资产；macOS arm64 额外使用同版本 x64 CLI 预装 Node 14 x64，正式 shim 仍由原生 arm64 Vite+ 提供。
- Node 五组 matrix 继续安装；Node 14/16 只保证项目上下文切换到目标 Node 并能切回，不扩展 `vp` 全命令兼容范围。
- pnpm 与 Node 独立解析：项目声明 pnpm 时使用声明版本；未声明时使用 latest，不建立 Node/pnpm 静态绑定。
- Vite+ global package 必须由锁定 Current Node 承载；Bun 仍可作为已有 global provider 选项。

### 迁移与安全

- 旧 nvm/fnm/proto Node 与 global package 都进入只读盘点；proto 仅作为 legacy 来源，不再作为目标 adapter/provider。
- 停用旧 manager 的 rc/PATH 入口；`.proto` 目录只保留并给出手工处理建议，自动清理仍仅允许 `.nvm`/`.fnm`。
- 当前项目存在 `.nvmrc` 且不存在 `.node-version` 时，仅复制有效版本声明到 `.node-version`；不得运行完整 `vp migrate`。
- 保持 asset gate → backup → mutation → verify → cleanup 的事务顺序；required consumer 失败不得绕过。
- 用户可见 CLI 保持单一根命令 `run()`，不得新增 subcommand、alias 或旧入口副作用。

### 测试边界

- 单元测试覆盖资产选择、计划、shell、snapshot、legacy proto 盘点、`.nvmrc` 窄迁移与 Vite+ 安装命令契约。
- 更新 Docker E2E 以验证 Vite+ shim、Node/pnpm 来回切换、未声明 pnpm=latest、global package 固定 Current Node。
- 本任务只执行非 Docker 质量门禁与 E2E shell 静态检查；完整 Docker E2E 由用户执行。
- 难以解决且不影响其余实现的问题允许记录后跳过，最终集中请求用户决策。

## Acceptance Criteria

- [x] 激进模式源码、测试和文档不再把 proto 作为目标 manager/provider/asset consumer。
- [x] Vite+ 0.2.4 平台资产和 package consumers 在首个 mutation 前完成门禁。
- [x] Vite+ 初始化可预热五组 Node；声明 pnpm 按声明版本，未声明 pnpm 使用 latest。
- [x] macOS arm64 初始化路径能用 x64 Vite+ bootstrap Node 14，且原生 shim 可在 Node 14 x64 与 Node 16+ arm64 间切换。
- [x] Vite+ global package 固定使用锁定 Current Node，不随 legacy 项目 Node 改变。
- [x] 现有 proto 只读盘点、rc/PATH 脱离、目录保留和手工提示均有覆盖。
- [x] `.nvmrc` 只做 `.node-version` 窄迁移，不运行 `vp migrate`。
- [x] `pnpm typecheck`、`pnpm lint:fix`、`pnpm test:run`、`pnpm build` 通过。
- [x] `test/docker-e2e.sh` 更新且 `bash -n` 通过；完整 Docker E2E 留给用户执行。
- [x] README 与 Trellis spec 描述 Vite+ 目标架构，proto 仅以 legacy 来源出现。

## Out of Scope

- Node 14/16 下 `vp install/build/test/check/run` 的广泛兼容保证。
- 修补 Vite+、Node、pnpm 或第三方包的上游兼容问题。
- 自动删除 `.proto`。
- 修改保守模式 nvm/fnm、Corepack/npm 规则。
- 运行完整 `vp migrate`。
