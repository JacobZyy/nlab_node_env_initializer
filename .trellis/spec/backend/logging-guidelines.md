# Terminal Output

- 默认输出中文、面向人；不输出 raw JSON、内部 enum、完整 child env 或 proxy。
- 首次确认前显示 mode、核心顺序、矩阵与不可回滚边界。
- 第二次确认前必须基于 fresh detection 显示 exact path/formula/version/dependent/global/reference 和无法迁移 package。
- final report 分别列出 `完成`、`未完成` 与 `部分完成`；不把已经删除的目标描述成已回滚。
- global stage 显示 `name@version`、所有来源、无法可靠重建项和 `vp list -g --json` 的实际 readback。
- reference 只显示位置/摘录、影响分类与关联 cleanup target，不改写文件、不终止进程。`Affected`/`Uncertain` 逐项显示；`Unaffected` 仅显示过滤数量。
- aggressive final report 固定显示 install/configure/globals/cleanup 各阶段的完成、失败、未执行或部分完成状态。

禁止：

```text
println!("{:#?}", environment_inventory)
```

正确：

```text
PNPM_HOME /Users/me/Library/pnpm：删除已验证 globals；保留 store
```
