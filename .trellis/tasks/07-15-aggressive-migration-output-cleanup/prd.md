# 激进模式迁移与输出收敛

> 状态：实现完成。任务独立于 `07-14-curl-bootstrap-standalone-entry`；按用户要求不运行 Docker E2E 或真实 HOME aggressive，交由用户手工验证。

## Goal

简化 aggressive 模式的 global package 迁移：能构造安装规格的 package 一律真实尝试并逐项记录；正确清理 FNM launcher 与实际数据目录；以 `.nvmrc` 作为项目 Node 版本唯一事实源；把 Preview、snapshot 和最终报告改成用户能直接判断动作与后果的表述。

## Background

当前实现混合了“安装前兼容性猜测”和“真实迁移结果”，因此会错误跳过 package；计划中的 FNM 删除路径、`.node-version` 动作和 PNPM_HOME 说明也与真实环境不一致。与此同时，终端输出暴露了 `consumer`、reason code 等内部模型，却没有说明真正会下载、保留或删除什么。

## Requirements

### R1. Global package 改为“逐项尝试、逐项记录”

现状证据：`src/lib/migration/inventory.ts:92-121` 自研 Node engine range parser；`src/lib/migration/dedupe.ts:5-23` 在安装前按 package 类型和兼容性过滤。它们会把声明 `node: ">= 4"` 的 `cowsay@1.6.0` 在 Node 24 上误判为不兼容。

- inventory 范围保持为活动 npm globals 与 PATH 中有效 Bun globals；不扩展到历史 Node 或 `.proto`。
- 删除 engine range 解析及 native addon、无 bin、bin conflict、来源类型等兼容性预判；只要能从合法 package 名和观测精确版本构造安装规格，就执行一次独立的 Vite+ global 安装。
- 每个 package 记录独立的 `installed`、`failed` 或 `not-attempted` 结果；一个普通 package 失败不得吞掉其他结果，也不得阻断 Vite+ 工具链、PATH cutover 或 FNM cleanup。
- `npm/corepack` 随 Vite+ 管理的目标 Node 提供；`pnpm` 由 Vite+ provision。三者不重复安装旧 global 版本，但 Preview 必须说明目标来源，不得显示成“跳过”或“未迁移”。
- `nrm` 属于用户 global package，使用与普通 package 相同的 Vite+ global 安装通道，同时是必须可用的基础 CLI：
  - 旧环境存在 nrm 时安装 inventory 观测到的精确版本；不存在时安装上游默认版本。
  - 安装后补齐 zz/taobao，保留既有 current source，并验证命令、版本与 source；失败时在 PATH cutover 前阻断整体。
  - 不得再把 nrm 标记为 `excluded`。
- 同名不同版本、非法 package 名或无精确可重建版本等物理限制必须记为 `not-attempted` 并用中文说明，不能伪装为成功。
- Bun 来源只有在对应 Vite+ 安装成功后才能删除旧副本；失败或未尝试时保留。
- npm/FNM 来源失败后仍按用户已授权计划清理 FNM；最终报告必须明确原 package 是否已随 FNM 删除。cleanup 本身失败时则如实说明旧目录可能仍在。

### R2. `.node-version` 固定为 `.nvmrc` 的相对软链

现状证据：`src/lib/migration/nvmrc.ts:17-27` 只在 `.node-version` 缺失时复制 `.nvmrc`，会长期维护两份普通文件。当前项目两者都是值为 `24.15.0` 的普通文件。

- `.nvmrc` 是 nvm 与 Vite+ 共用的唯一项目 Node 版本事实源。
- `.nvmrc` 存在时，目标状态固定为 `.node-version -> .nvmrc` 的相对 symlink；不得复制或改写 `.nvmrc` 内容。
- `.node-version` 是普通文件、错误 symlink、broken symlink 或与 `.nvmrc` 内容冲突时，先进入 transaction backup，再统一替换；Preview 显示覆盖动作。
- 已正确链接时保持不变。只有 `.node-version`、没有 `.nvmrc` 时不反向生成源文件。
- rollback 必须恢复原普通文件及 mode，或原 symlink target/缺失状态。

### R3. 同时清理 FNM launcher 与真实数据目录

现状证据：`src/lib/plans/aggressive.ts:16-56` 只从 manager executable 推导 HOME 直属目录；`src/lib/migration/cleanup.ts:4-37` 只允许 `.nvm/.fnm`。当前 launcher 是 `$HOME/.fnm`，`FNM_DIR` 实际是 `$HOME/.local/share/fnm`。

- Preview 区分 FNM launcher 与 data，当前环境删除清单至少包含以上两个绝对路径并去重。
- `FNM_DIR` target 必须重新通过 realpath、HOME 边界、symlink、basename 和已知 FNM data 结构校验；不得把环境变量值直接交给 recursive delete。
- fresh-shell 验证前不得删除任何 FNM 路径；cleanup 逐项记录成功与失败。
- `.proto` 继续不读取、不修改、不删除。

### R4. 明确保留 standalone PNPM_HOME

当前 Fish 配置通过 `PNPM_HOME=/Users/jacobzha/Library/pnpm` 与 `$PNPM_HOME/bin` 提供旧 standalone pnpm；它不属于 FNM Node 数据。

- 本版本保留 Fish PNPM_HOME block、环境变量、bin 和整个目录，不扩大 cleanup。
- Preview 必须说明：Vite+ block 最后 prepend 后，fresh shell 的 `pnpm` 优先解析到 `~/.vite-plus/bin/pnpm`；但旧 executable、环境变量和 fallback 路径仍存在。
- “成功迁移的 CLI 由 Vite+ 提供”只能描述当前 PATH 权威，不能暗示旧 pnpm provider 已被删除。

### R5. 下载行为改用人话说明

现状证据：aggressive 的 `ExecutionPlan.assets` 固定为空，真实下载由 Vite+ installer/shim 在确认后完成，见 `src/lib/network/assets.ts:108-115`；`src/lib/output.ts:20-22,45-70` 却输出 `资产门禁: 0 项（consumer: none）`。

- 用户输出禁止出现 `资产门禁`、`consumer: none`。
- conservative Preview 写明：“执行前下载并校验 N 个安装文件；全部准备成功后才修改环境。”
- aggressive Preview 写明：“确认后由 Vite+ 按步骤下载并验证；切换 PATH 前失败会停止并保留或恢复旧环境。”
- `network: ready` 只表示探测地址可达，不得暗示安装文件已经下载。

### R6. 统一修正低优先级展示

- `manager: proto` 改为“检测到 legacy `~/.proto` 目录”，不宣称 proto 可执行或有效。
- baseline 独立显示 `corepack=active|installed-disabled|missing`，不把状态挂在 pnpm 版本后。
- 工具版本去除重复产品名前缀与 Node 可选 `v`，例如 `fnm@1.39.0`、`node@24.15.0`。
- 普通 snapshot 把 `packageManager` 缩短为 `pnpm@10.12.4`；完整 `+sha...` integrity 只在 `--verbose` 显示。
- package 计划与结果使用中文动作，不直接暴露 `excluded`、`engine-incompatible` 等内部 reason code。
- provider 文案仅对实际安装成功的 CLI 写“由 Vite+ 提供”；失败或保留项显示原 provider 与 cleanup 后果。
- legacy reference 按 `file + line + action` 去重；自动移除的 init/marker 行显示“将自动移除”，不得标为“仅报告”。

### R7. 保持不变的边界

- 最终确认保持当前默认 Yes。
- 不新增 Rosetta 检测或 Node 14/16 风险提示。
- 不展示预计下载量、磁盘占用或耗时。
- 不改变五组 Node/pnpm matrix、Vite+ 上游默认版本策略、`.proto` no-touch 或单根命令约束。
- 不运行 `test/docker-e2e.sh`，不对真实 HOME 执行 aggressive；用户手工 E2E。实现仍须通过不触碰真实 HOME 的类型、lint、单元测试、build 和静态检查。

## Acceptance Criteria

- [x] AC-01（R1）：`cowsay@1.6.0` 不再因 `engines.node = ">= 4"` 被预判跳过；结果来自真实安装尝试。
- [x] AC-02（R1）：每个候选都有独立结果；普通 package 单项失败后其余 package、PATH cutover 与 FNM cleanup 继续。
- [x] AC-03（R1）：只删除成功迁移的 Bun package；失败项保留并报告。
- [x] AC-04（R1）：npm/Corepack 来自 Vite+ 目标 Node，pnpm 由 Vite+ provision；nrm 作为 required global 使用旧精确版本或缺失时默认版本，并完成 zz/taobao 配置。四者均不显示为跳过。
- [x] AC-05（R1）：最终报告区分 Vite+ 已承接、Bun 副本保留/删除、失败 npm package 随 FNM 删除和 cleanup 未完成。
- [x] AC-06（R2）：执行后 `.node-version` 是指向 `.nvmrc` 的相对 symlink；rollback 可恢复原文件 mode、原链接或缺失状态。
- [x] AC-07（R3）：Preview 精确列出 `$HOME/.fnm` 与 `$HOME/.local/share/fnm`；fresh-shell 验证后逐项安全清理。
- [x] AC-08（R3）：越界、symlink 或伪造结构的 FNM_DIR 被拒绝，且 `.proto` 不受影响。
- [x] AC-09（R4）：Preview 说明 PNPM_HOME 只被 Vite+ PATH 覆盖，本版本仍完整保留。
- [x] AC-10（R5）：Preview 正确区分 conservative 的执行前下载与 aggressive 的确认后分阶段下载，不出现 `资产门禁` 或 `consumer: none`。
- [x] AC-11（R6）：manager、baseline、版本、packageManager、package 动作、provider 与 reference 输出符合 R6。
- [x] AC-12（R7）：确认默认值、Rosetta/容量展示、五组 matrix、Vite+ default、proto no-touch、单根命令和 fresh-shell-before-cleanup 均不回归。
- [x] AC-13（R7）：不运行 Docker E2E 或真实 HOME aggressive；其余约定质量命令通过。

## Out of Scope

- curl cold bootstrap、standalone 构建、制品发布与签名。
- 历史 Node global inventory。
- `.proto` 内容盘点或清理。
- standalone PNPM_HOME cleanup。
- Node/pnpm matrix 或 Vite+ default 版本策略变更。
