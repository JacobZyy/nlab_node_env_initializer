# Implementation Plan

## Phase 1 — Contracts and assets

- [x] 更新 constants/types，把 aggressive target/provider/consumer 改为 Vite+。
- [x] 锁定 Vite+ 0.2.4 各平台 CLI 资产与 digest。
- [x] 更新 snapshot/inventory，识别 Vite+ 并把 proto 限定为 legacy-only。

## Phase 2 — Manager and network gate

- [x] 新增 Vite+ installer、fixture、Node 14 x64 bootstrap 和 global install helpers。
- [x] 删除 proto 目标 installer/adapter 路径。
- [x] 把 aggressive asset collection/staging 改为 Vite+ consumer。
- [x] 增加 Vite+ installer/asset/inventory 单元测试。

## Phase 3 — Plan, transaction and shell

- [x] 更新 aggressive preview/execution/runtime/output/app provider 流程。
- [x] 更新 shell block与 fresh-shell verify。
- [x] 增加 `.nvmrc` → `.node-version` 窄迁移和事务回滚。
- [x] 保留 `.proto`，只移除其 shell/PATH 权威入口并报告手工建议。

## Phase 4 — Docs and E2E contract

- [x] 更新 README 与 Trellis specs。
- [x] 更新 Docker E2E 为 Vite+ fixture/shim/global package 契约。
- [x] 删除或改名仍把 proto 当目标的测试与文案。

## Phase 5 — Verification

- [x] `pnpm lint:fix`
- [x] `pnpm typecheck`
- [x] `pnpm test:run`
- [x] `pnpm build`
- [x] `bash -n test/docker-e2e.sh`
- [x] `git diff --check`
- [x] 审计 `rg -i proto`，仅允许 legacy 语义残留。
- [x] 记录未运行 Docker E2E，并给用户可直接执行的命令。

## Verification

- 2026-07-14：`pnpm lint:fix`、`pnpm typecheck`、`pnpm test:run` (44 files / 275 tests)、`pnpm build`、CLI `--help/--version`、两份 shell `bash -n` 与 `git diff --check` 通过。
- 未运行真实 Docker aggressive E2E；用户执行：`NLAB_E2E_AGGRESSIVE=1 ./test/docker-e2e.sh`。
