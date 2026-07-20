# Terminal Output

- 默认输出中文、面向人；不输出 raw JSON、内部 enum、完整 child env 或 proxy。
- 首次确认前显示 mode、核心顺序、矩阵与不可回滚边界。
- `zz` 首次确认前显示 fresh 选定的 Vite+/nvm/fnm executor、项目根、`.nvmrc`、`.node-version`、`package.json#packageManager` 的精确变化，以及本地 install/approval/frozen verify 顺序；取消不得输出已修改措辞。
- 第二次确认前必须基于 fresh detection 显示 exact path/formula/version/dependent/global/reference 和无法迁移 package。
- final report 分别列出 `完成`、`未完成` 与 `部分完成`；不把已经删除的目标描述成已回滚。
- global stage 显示 `name@version`、所有来源、无法可靠重建项和 `vp list -g --json` 的实际 readback。
- reference 只显示位置/摘录、影响分类与关联 cleanup target，不改写文件、不终止进程。`Affected`/`Uncertain` 逐项显示；`Unaffected` 仅显示过滤数量。
- aggressive final report 固定显示 install/configure/globals/cleanup 各阶段的完成、失败、未执行或部分完成状态。
- `zz` final report 分开显示已完成 declarations、package manager 已生成内容与未完成命令；不得声称回滚 pnpm policy、lockfile 或依赖目录。
- 保守首次 preview 显示将配置所选 manager 的自动切换 hook；final 仅为本次确实改变的 shell 文件输出准确 `source <file>`。不得在子进程中声称已经使父 shell 生效。
- 不读取或输出 registry auth config；命令摘要、verbose 输出与失败末行均不得包含 registry 凭据。

禁止：

```text
println!("{:#?}", environment_inventory)
```

正确：

```text
PNPM_HOME /Users/me/Library/pnpm：删除已验证 globals；保留 store
```
