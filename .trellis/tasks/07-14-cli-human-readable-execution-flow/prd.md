# CLI 人类可读执行预览与进度反馈

## Goal

让用户在任何环境 mutation 前理解保守/激进方案即将执行的行为并明确确认；执行中获得逐步反馈，结束时看到简洁、可操作的结果，不再面对内部 JSON dump。

## Confirmed Facts

- 当前 `src/app.ts` 的 `confirmPlan()` 和两条完成路径直接打印 `JSON.stringify(...)`。
- `ExecutionPlan.steps` 已包含稳定的 `id`、`phase`、`description`，可作为统一进度事实源。
- journal 需要继续保存结构化执行状态；终端展示不应改变事务语义。
- 用户授权由实现者自行收敛方案并直接推进到完成。

## Requirements

- 保守、激进方案在执行前输出人类可读预览：方案、manager/provider、Node/pnpm、default、资产门禁、配置变更、旧环境影响、迁移 package/异常、清理策略。
- 预览后必须明确询问“确认执行”；取消退出码 `0`，且不得创建 execution journal 或发生 mutation。
- `--yes` 可跳过确认，但仍显示预览；非交互模式仍显示相同语义的文本。
- 每个 plan step 开始、成功、失败均显示 `description`，不得只显示内部 step id。
- rollback 显示恢复进度与结果。
- 最终输出人类可读 complete/partial/failed 总结，包含 backup/journal、失败 step、旧目录保留/清理状态与恢复提示。
- 终端不得输出完整 preview/outcome JSON；结构化 journal 保持不变。
- 输出 formatter 为纯函数，可在无 TTY、无真实 HOME、无网络条件下测试。

## Acceptance Criteria

- [x] 激进方案确认前能清楚看到将停用旧 manager/Corepack、安装 proto/toolchains、迁移 CLI、修改 shell，以及旧目录处理方式。
- [x] 保守方案确认前能看到 manager、五组 pair、pnpm provider、nrm provider、default 与 shell 配置行为。
- [x] 用户拒绝确认时 exit `0`，无 journal、backup、shell mutation。
- [x] 执行过程逐步输出 start/success/failure；失败时输出 rollback。
- [x] 成功、部分完成、失败均有人类可读总结，无裸 JSON dump。
- [x] journal schema/写入行为和 transaction 顺序保持兼容。
- [x] formatter、确认边界、进度回调有回归测试；全量门禁和 Docker E2E 通过。

## Out of Scope

- 新增 `--json` 公共接口。
- 改变 manager/proto/Corepack 安装策略或事务 phase 顺序。
- 重新设计 prompts 视觉主题。
