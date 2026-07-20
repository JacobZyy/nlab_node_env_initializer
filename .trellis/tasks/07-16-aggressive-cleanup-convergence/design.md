# Design：激进清理收敛与阶段终报

## 1. 收敛边界

维持现有流程顺序：

```text
install -> configure -> globals -> cleanup plan/confirm -> cleanup
```

不建全局 rollback engine。每阶段返回结构化结果；fatal error 转为失败阶段并停止，cleanup item error 收集后继续。

## 2. Multishell root 归一

`FNM_MULTISHELL_PATH` 可为 `<root>/session`。新增纯函数，自 candidate 向祖先查找首个 basename=`fnm_multishells` 的目录；仅此根进入 BTreeSet。常见 root 仍作 fresh fallback。删除函数对不存在 target 返回 already absent；存在 target 仍执行既有 HOME/symlink/marker 校验。

## 3. PNPM_HOME 分类

将目录项分三类：

- removable：`global`、根下 `pnpm/pnpx`、`bin/pnpm|pnpx|pn|pnx`，且 launcher 内容/realpath 可证明调用 PNPM_HOME 内已检测 pnpm global。
- preserved-known：`store`、cache 类通用目录。
- preserved-unknown：其他内容。

执行后：仅 `preserved-known` 剩余为成功并报告保留；存在 `preserved-unknown` 为 partial。不得递归删除仍含 store/unknown 的 PNPM_HOME。

## 4. Reference classifier

`detect_references` 不再直接产生“旧引用”；先产生 `ReferenceCandidate`，后以 cleanup impact set 分类。

Impact set 包含 nvm/fnm data roots、multishell roots、PNPM_HOME、将删除 launcher、Homebrew toolchain executable/prefix 与将移除 manager 名称。

候选来源维持有界 roots，但跳过 backup、lockfile、`node_modules`、cache/store 与当前 CLI process。提取 exact absolute path；落在 impact root 内为 `Affected`。明确 `nvm use/exec`、`fnm env/use/exec` 且 provider 将删除时为 `Affected`；仅能识别变量化旧 provider而无法解析 path 时为 `Uncertain`。其他为 `Unaffected`，仅计数。

`ReferenceFact` 增加 impact kind 与 matched target/evidence。preview/final 不把 report-only reference 记作“完成 mutation”。

## 5. 阶段终报

新增 stage ledger：stage name、status、notes、failure、rollback notes。`run_aggressive` 在每个阶段边界捕获 `AppError` 并构造 `RunSummary`，不令 expected error 越过 app boundary。cleanup 继续复用 `StageOutcome`。

状态为 `Completed`、`Failed`、`Skipped`、`Partial`。终报固定输出阶段摘要，再输出 cleanup item failures。任何 failed/partial 皆 exit 1。

配置回滚沿用 expected-content guard。nrm 由外部命令维护，若无法证明可逆状态，则报告“未回滚 nrm”，不伪造成功；本任务优先保证 shell rollback 与诚实终报。

## 6. 测试

- 纯函数：multishell normalization、PNPM_HOME entry classification、reference impact classification。
- TempDir：幂等删除、store preserve、unknown preserve。
- fake Runner：每一前置阶段 failure 均停止后续命令并生成 stage ledger；cleanup item failure 继续。
- 既有 45 项测试保持通过。

## 7. Fish 结构化清理与 fixture guard

Fish 变换先识别 `if/for/while/switch/function/begin ... end`。若 legacy 引用出现在 block header，则按嵌套深度删除完整 block；普通 legacy 行仍精确删除。如此既能处理 `if ... "$PNPM_HOME"`，又不会把外层无关 block 一并清空。PNPM_HOME 后置清理复用相同结构函数。

manual E2E 对 `.fish` 文件采用 staged rewrite：输入须通过 `fish -n`；若只命中已知三行孤立残片，则在快照已完成的前提下窄修复并重新校验。输出和追加 fixture 都先写同目录临时文件，经 `fish -n` 后才 `mv`；失败删除临时文件并保留原配置。

## 8. Installer 网络瞬断

保留系统 `curl`、session proxy overlay、3 次有限重试。增加 `--retry-all-errors`，使 exit 35 等 TLS/connect 瞬断进入既有重试；不无限循环，不切换 insecure TLS，不猜测 localhost proxy。最终仍失败则由 install stage ledger 终止后续阶段。

## 9. Manual E2E evidence station

`collect-state.sh` 是纯只读采集器，固定输出 case、Vite+ globals/default runtime/nrm、Bun globals、旧 manager roots、PNPM_HOME、shell syntax/loader/reference 残留。HTML 采用“飞行记录单”式顺序 rail；每 case 含命令、选择路径、expected oracle、setup/CLI/post-check 粘贴区与 exit/status。浏览器 localStorage 以 case/field 键保存；导出只生成 Markdown 到 clipboard，不上传网络。

HTML 所列为需求真相。若 observed output 缺少 Bun/npm provider package、残留重复 loader 或误报无害 stale-PATH filter，应标 fail，不因 CLI 自报 `结果：完成` 而改写 oracle。

## 10. Fish 启动时同步 zsh

Vite+ v0.2.4 的 `vp env setup` 在非 `--env-only` 路径成功后恒打印各 shell 的 `Next Steps`，并非 Fish 专属条件。上游 installer 则独立探测所有已安装 shell：zsh 存在时总写 `$ZDOTDIR/.zshenv`，已有 `.zshrc` 时亦写入。

CLI 不依赖 installer 本次确实运行：复用既有 Vite+ 时同样在 configure 阶段保证 zsh 环境入口。以 `.zshenv` 为 AI/非交互 zsh 的必达入口；清除同文件内上游 snippet 与旧 CLI block 后写入单一 managed block。其他已知配置文件仍纳入扫描与清理，避免旧 loader 与新 block 重复。

## 11. FE dist 与根 release 分层

VitePress 固定以 `/node_cli_initializer/` 为部署 base，并以 `renderBuiltUrl` 将 build asset 索引至 `https://s1.zhuanstatic.com/u/node_cli_initializer/static`；assembler 把全部 HTML、route、`hashmap.json` 与 `img/terminal.svg` 放入 `dist/webserver`，把 VitePress `static` 目录及 `vp-icons.css` 抽至 `dist/static`。如此 `/node_cli_initializer/guide/*`、`/node_cli_initializer/maintainer/*` 可由 webserver 直接响应，build asset 独立由 CDN 发布，terminal 则由 webserver 响应。pre-commit 将 archive/checksum 写入根 `release/<version>`；assembler 仅读其 checksum 与平台列表，不复制进 `dist`。同一 installer 写入 webserver/static 两处，默认下载入口固定为 GitLab `master/release`；verification 拒绝 dist 根 index、static 内 HTML、非 CDN build asset 引用、两 installer 差异及 dist 内 release archive。
