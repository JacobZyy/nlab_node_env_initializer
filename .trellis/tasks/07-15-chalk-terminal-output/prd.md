# Chalk 终端输出优化

## Goal

使用 Chalk 为 CLI 建立统一、克制、可降级的视觉语义，让用户快速区分计划层级、执行状态、风险和诊断信息；补齐 Vite+ installer 与 default environment setup 的子阶段进度，避免长时间只显示泛化状态。

## Background

- 仓库是 Node.js 22+、strict TypeScript、ESM-only；`tsdown.config.ts` 将运行时库 bundle 到单一 `dist/index.mjs`，发布包保持零运行时依赖。
- `src/lib/output.ts` 已集中格式化计划预览、step 生命周期、rollback 和执行总结，但多数内容仍是纯文本；`src/app.ts` 另行拼装环境快照。
- `picocolors` 分散用于 `src/lib/run.ts`、`src/lib/install.ts`、`src/lib/confirm.ts`、`src/lib/failure.ts`、`src/lib/network/download-progress-tty.ts`，仅覆盖少量 `dim`、`green`、`cyan` 样式。
- `consola` 负责日志级别和输出通道，`@clack/prompts` 负责 prompt/spinner，`cli-progress` 负责资产下载条；本任务不替换这些库。
- `install-vite-plus` 在 TTY 中只有 `正在准备 Vite+（必要时下载并安装）` 一条 spinner 文案。内部下载 installer、运行 installer、验证 CLI 均被合并。
- `bootstrap-vite-plus-defaults` 内部依次运行 `vp env setup --env-only`、验证 Node、`vp install -g pnpm nrm`、验证版本、配置 nrm source；当前只有 step 级开始/完成信息，子阶段不明确。
- 当前产品只暴露根命令 `nlab-node-env-init`；颜色和进度优化不得新增 subcommand、alias 或公共 flags。

## Requirements

### R1. 依赖与 bundle

- 使用 ESM 版 Chalk，放入 `devDependencies`，由 tsdown bundle 进 `dist/index.mjs`。
- 删除 `picocolors` 的源码引用、直接依赖和 lockfile importer 条目；其他开发工具的传递依赖不在本任务范围。
- 不新增 `@types/chalk`，不新增发布时 `dependencies`。

### R2. 统一语义主题

- 建立单一语义样式入口，覆盖 heading、accent、muted、success、warning、error、danger、command、path/value。
- 业务 formatter 选择语义角色；各模块不得散落任意 RGB/hex 配色。
- 颜色只能辅助理解。标题、状态词、命令和错误内容在无色模式仍须明确。
- 保留现有文案、布局和信息顺序；仅允许为 Vite+ 进度补充必要文案。

### R3. 输出覆盖

- 统一处理环境快照、network report、conservative/aggressive 计划预览、step start/progress/complete/fail、rollback 和最终总结。
- 替换 verbose command、自动确认、安装提示、nrm 提示、failure summary、TTY 下载进度中的 `picocolors` 用法。
- 保持 Clack prompt/spinner 自有结构，不重绘第三方 installer 或继承输出的子进程内容。

### R4. Vite+ 子阶段进度

- `install-vite-plus` 明确展示：检查/复用现有 Vite+、下载 installer、运行 installer、验证 CLI。
- `bootstrap-vite-plus-defaults` 明确展示：执行 `vp env setup --env-only`、验证 default Node、安装 default pnpm/nrm、验证版本、配置并验证 nrm source。
- TTY 中正在运行的 Vite+ installer 使用现有 Clack spinner 的 `message()` 更新当前阶段，不产生多条滚动噪声。
- 无 spinner 的阶段和非 TTY 环境输出稳定的 `进度：...` 文本行。
- 保留上游命令当前 stdout/stderr 策略；本任务不解析虚构百分比，不把未知总量伪装成进度条。
- 子阶段信息只描述已开始或已完成的真实操作；失败仍由所属 plan step 报告并沿用现有 rollback。

### R5. 终端兼容与行为稳定

- 使用 Chalk 的终端能力检测；非彩色终端和显式禁色环境不含 ANSI 控制序列。
- 不新增 `--color`、`--no-color` 等公共 flags；保留 Chalk 支持的环境和进程级覆盖机制。
- TTY 与非 TTY 保留相同业务信息、状态顺序和退出码。
- 不改变 snapshot、plan、transaction、journal、rollback、cleanup、network gate 或 migration 数据与边界。

### R6. 验证与交付

- 纯 formatter/theme 测试覆盖强制彩色与强制无色；无色结果继续满足现有语义断言。
- 单测覆盖 Vite+ progress callback 的阶段和顺序。
- 运行受影响单测、全量单测、typecheck、lint、build、diff check、bundle `--help`/`--version`；任务范围门禁必须通过，全仓既有失败按用户要求记录后跳过。
- 按用户要求，不运行 Docker E2E 或其他 E2E；最终明确列出该跳过项，交由用户手动测试。
- 最终交付说明原本输出行为、优化后的差异、Vite+ 进度新增点和手动测试建议。

## Acceptance Criteria

- [x] AC-01：`package.json`、`pnpm-lock.yaml`、`src/` 不再存在 `picocolors` 直接依赖或 import；Chalk 位于 `devDependencies`。
- [x] AC-02：TTY 彩色输出稳定区分标题、次要信息、成功、警告、失败和破坏性提示，状态仍有文本标签。
- [x] AC-03：无色模式不含 ANSI 控制序列，内容、顺序和关键信息与彩色模式一致。
- [x] AC-04：环境快照、network report、两种计划预览、step、rollback、执行总结、verbose command、failure summary、TTY 下载进度使用统一语义主题。
- [x] AC-05：Vite+ installer 的下载、执行、CLI 验证与 default setup 的 Node、pnpm/nrm、nrm source 子阶段均有明确进度。
- [x] AC-06：TTY installer 子阶段更新同一 spinner；非 TTY 及无 spinner 阶段输出确定性进度行；不得伪造百分比。
- [x] AC-07：Clack prompt/spinner 生命周期、Consola 级别、cli-progress 下载事件和子进程输出策略不变。
- [x] AC-08：确认边界、journal、mutation、rollback、cleanup、退出码和唯一根命令接口不变。
- [x] AC-09：任务范围单测、typecheck、定向 lint、build、diff check、bundle smoke 通过；全仓既有失败已记录并按用户要求跳过；自动 E2E 未运行并在交付中明确说明。
- [x] AC-10：构建仍产出单一 `dist/index.mjs`，发布包运行时 `dependencies` 仍为空。
- [x] AC-11：最终交付包含原输出与优化点对比，以及 Vite+ 手动验证建议。

## Out of Scope

- 自动 E2E；由用户手动执行。
- 新增颜色配置文件、主题选择器或公共 CLI color flags。
- 改变工具链安装策略、网络门禁、事务 phase、migration 或 cleanup 规则。
- 替换 Consola、Clack 或 cli-progress。
- 为第三方 installer/子进程输出注入或重写 ANSI 样式。
- 无可靠总量时展示下载百分比或虚构进度条。

## Technical Notes

- 任务按复杂任务处理：颜色主题横跨输出模块，Vite+ 子阶段需要新增 runtime progress contract。
- 用户已明确要求优化方案后直接进入 Trellis 开发模式；无需再次等待实施授权。
