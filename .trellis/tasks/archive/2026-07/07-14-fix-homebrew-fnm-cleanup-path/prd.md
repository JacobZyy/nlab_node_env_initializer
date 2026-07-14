# 修复 Homebrew fnm 清理路径误判

## Goal

激进迁移只允许清理 `$HOME` 直下的 `.nvm` / `.fnm`。Homebrew 安装的 `fnm` 不得生成 `/opt/homebrew` 清理候选；任何清理门禁拒绝都必须正常收尾运行记录。

## Background

- 现场 snapshot 将 `fnm` 记录为 `/opt/homebrew/bin/fnm`。
- `src/lib/plans/aggressive.ts:39-45` 对不含 `/.fnm/` 的路径执行两次 `dirname()`，生成 `/opt/homebrew`。
- `src/lib/migration/cleanup.ts:4-17` 正确拒绝非 `$HOME/.nvm`、`$HOME/.fnm` 路径，避免误删 Homebrew。
- `src/app.ts:337-349` 的交互式清理分支未捕获该拒绝，导致已验证主流程退出并让 journal 停留在 `executing`。

## Requirements

- R1：`oldManagerPaths` 只能包含 `$HOME/.nvm`、`$HOME/.fnm`；不得从任意 `fnm` executable 路径推导父级目录。
- R2：`/opt/homebrew/bin/fnm` 等包管理器安装路径仍可作为 manager 参与盘点和迁移，但不得进入旧目录删除提示或执行计划。
- R3：交互式清理发生校验或删除失败时，进程不得抛出未捕获异常；必须记录失败路径、写入 `partial` journal、打印执行摘要并返回失败退出码。
- R4：保留清理层现有安全约束：全部目标先校验，拒绝 symlink，任何目标校验失败时不删除其他目标。
- R5：不改变根命令、交互授权、`--yes` / `--cleanup-old-env` 语义及非交互事务顺序。

## Acceptance Criteria

- [x] snapshot 中 `fnm.path=/opt/homebrew/bin/fnm` 时，preview 不含 `/opt/homebrew`，且不出现旧目录删除提示。
- [x] snapshot 中 `fnm.path=$HOME/.fnm/bin/fnm`、`nvm.path=$HOME/.nvm` 时，preview 仍精确生成对应 HOME 直属目录。
- [x] 交互式清理拒绝或失败时，journal 最终状态为 `partial`，打印失败信息与摘要，应用返回 `1`；主流程成果不回滚。
- [x] 清理安全测试继续证明：symlink 或越界目标导致零删除。
- [x] `pnpm typecheck`、`pnpm lint:fix`、`pnpm test:run`、`pnpm build` 通过。

## Out of Scope

- 卸载 Homebrew `fnm` package 或删除 `/opt/homebrew` 下任何内容。
- 修改已完成现场 run 的历史 journal。
- 调整 proto、Node、pnpm 版本矩阵或 global CLI 迁移逻辑。

## Technical Notes

- 轻量 bugfix，PRD-only。
- 现场 run `cc560aec-9436-4c41-94cf-3924a40be005` 已完成全部主流程步骤；本 task 只修未来运行行为。

## Verification

- 最终 HEAD 上 `pnpm lint:fix`、`pnpm typecheck`、`pnpm test:run`（43 files / 268 tests）、`pnpm build`、CLI `--help` / `--version`、`test/docker-e2e.sh` 全部通过。
- Docker daemon 不可用；E2E 按脚本设计回退 identical isolated HOME fixture，覆盖 bash/zsh/fish、rerun、old-route rejection、network zero-mutation。
- 代码与回归测试随并行集成提交落入 `341e618`；本 task 的 transaction spec 条款落入 `fa4b206`，未制造重复 commit。
