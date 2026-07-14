# Implement Plan: CLI 人类可读执行流

## 1. Formatter

- [x] 新建 `src/lib/output.ts`：保守/激进预览、step label、最终结果 formatter。
- [x] 单测关键行为、migration exceptions/references、partial/failure summary。

## 2. Transaction Events

- [x] 扩展 `ExecutionContext`：`onStepStarted`、`onStepFailed`。
- [x] `executePlan()` 在每步执行前/失败后触发，rollback 继续使用现有 callback。
- [x] 回归测试事件顺序。

## 3. Orchestrator Integration

- [x] 在确认前构建 plan 并展示 formatter 输出。
- [x] 删除终端 `JSON.stringify(preview/outcome/cleanupResult)`。
- [x] 接入 start/success/failure/rollback 进度与最终总结。
- [x] 保持确认前无 journal/mutation；`--yes` 仍展示预览。

## 4. Validation and Finish

- [x] targeted tests、typecheck、lint。
- [x] 全量 test/build/diff-check/help/version/Docker E2E。
- [x] 更新 output/logging spec。
- [ ] 提交、归档、journal。

## Rollback Points

- `src/lib/transaction/plan.ts`：回调不得改变执行/rollback 控制流。
- `src/app.ts`：确认边界必须保持在 journal 和 mutation 前。
