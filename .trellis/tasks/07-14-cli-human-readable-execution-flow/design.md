# Design: CLI 人类可读执行流

## Boundaries

- 新建 `src/lib/output.ts`，只负责把 snapshot/preview/plan/outcome 格式化为文本行。
- `src/app.ts` 负责展示、确认、journal 与 cleanup 交互，不自行拼装复杂 JSON。
- `executePlan()` 增加可选 `onStepStarted` / `onStepFailed` 回调；现有完成和 rollback 回调兼容保留。
- plan 的 `description` 是用户可见 step 文案事实源；id 只用于 journal/diagnostics。

## Flow

```text
diagnose -> build preview/assets/plan -> render preview -> confirm
  -> journal planned -> step started/completed/failed -> rollback feedback
  -> render final summary
```

Plan 必须在确认前构建，以便预览准确列出实际 steps；runtime 构造允许创建内存对象，但不得 mutation。journal 延迟到确认后创建。

## Output Contract

- 标题和列表使用 plain Unicode 文本，兼容 TTY/CI。
- 不使用 ANSI 作为测试契约；测试断言关键语义文本。
- URL 只显示 source/consumer 计数，不重复暴露 asset payload。
- 迁移异常按数量与 package/reason 展示；绝对路径引用列出文件/行号。
- failure summary 显示 failed description、error、rollback 成功/失败项。

## Compatibility

- 不改变 exit code、plan validation、step order、journal schema。
- `--yes` 仅跳过 prompt，不隐藏预览。
- 清理旧目录仍在主流程 verify 后独立确认。
