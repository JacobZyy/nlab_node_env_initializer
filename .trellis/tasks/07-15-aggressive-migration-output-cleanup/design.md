# Design：激进模式迁移与输出收敛

## 1. 不变量与执行顺序

激进模式仍保持以下硬边界：

```text
snapshot -> preview -> confirm -> backup
  -> Vite+ / default Node / pnpm
  -> .node-version symlink
  -> five toolchains
  -> required nrm + ordinary globals
  -> shell cutover
  -> base toolchain + fresh-shell verify
  -> old-manager / successful-Bun cleanup
  -> journal + final report
```

- `nrm` 安装、版本、zz/taobao source 或命令验证失败时，视为基础工具链失败；不得切换 PATH，也不得清理旧环境。
- 普通 global package 的单项失败只形成一条执行结果，后续 package、PATH 切换和 FNM cleanup 继续执行。
- 普通 global package 的“迁移成功”只表示 `vp install -g <exact-spec>` 成功；不再用 engine、native addon、bin 数量、bin 冲突或运行结果替用户做兼容性判断。
- fresh-shell 的阻断性验证只覆盖 `vp/node/npm/corepack/pnpm/nrm` 与五组目标工具链，不再把普通 global package 的 bin 当成整体切换门槛。
- `.proto`、standalone `PNPM_HOME` 与 Bun runtime 不进入删除范围。

## 2. Global package 候选模型

### 2.1 Inventory 简化

`GlobalPackageRecord` 只保留重建和说明来源所需的信息：package 名、观测版本、来源类型、provider、所属旧 Node manager、Node 版本和 bin 名称。

- 删除 `satisfiesNodeEngine()` 及自研 range parser。
- inventory 不再计算 `native`、`engineCompatible`，也不再把这些字段交给 plan。
- aggressive 仍只盘点活动 npm globals 与 PATH 中有效的 Bun globals；不扫描历史 Node。

### 2.2 基础工具与用户 global 的归属

- `npm/corepack`：由 Vite+ 管理的目标 Node 自带，Preview 显示“随目标 Node 提供”，不进入旧 global package 重装队列，也不显示成跳过。
- `pnpm`：由 Vite+ 初始化目标 package manager，Preview 显示“由 Vite+ 安装上游默认版本”，不重复安装旧 global 版本，也不显示成跳过。
- `nrm`：属于用户 global package，使用与普通 package 相同的 `vp install -g` 通道；同时标记为 `required`，承担 source 配置和阻断性验证。
  - inventory 中存在 nrm：构造 `nrm@<观测精确版本>`。
  - inventory 中不存在 nrm：构造无版本规格 `nrm`，让 Vite+ 选择上游默认版本。

### 2.3 候选生成规则

新增明确的 plan-time candidate/result 分层：

```ts
interface GlobalPackageMigrationCandidate {
  name: string
  spec: string
  requestedVersion?: string
  required: boolean
  origins: GlobalPackageOrigin[]
  bins: string[]
}

interface GlobalPackageMigrationResult {
  name: string
  spec?: string
  required: boolean
  origins: GlobalPackageOrigin[]
  status: 'installed' | 'failed' | 'not-attempted'
  installedVersion?: string
  error?: string
}
```

- 只要观测到合法 package 名和精确版本，就构造 `<name>@<version>` 并真实尝试；来源是 registry/git/file 不作为预判门槛。
- 同名同版本记录合并 origins 与 bins；活动 npm 来源优先展示，Bun 来源仍保留在 origins 中，以便安装成功后清理 Bun 副本。
- 同名不同版本无法在一个 target global 里同时成立：选择活动 npm 版本；没有 npm 时选择稳定排序后的第一条。未选版本记录为 `not-attempted`，中文说明“目标环境同名包只能保留一个版本”。
- package 名或版本不足以构造安全精确规格时记录 `not-attempted`，不得伪装为安装成功。
- `npm/corepack/pnpm` 从候选生成器中分流到基础工具动作；`nrm` 不得进入 excluded/skip 分支。

现有 `MigrationException.reason` 中的 `engine-incompatible`、`native-addon`、`no-bin`、`invalid-bin`、`bin-conflict`、`unsupported-source` 不再参与迁移决策。内部如仍需 reason code，只保留“无法构造规格”和“同名版本未选中”两类物理限制，终端统一映射为中文动作。

## 3. 逐项安装、持久记录与失败语义

### 3.1 Vite+ manager helper

- `bootstrapVitePlusDefaults()` 只负责 default Node 与 pnpm。
- 新的单包 helper 每次只执行一个 `vp install -g <spec>`，返回结构化成功/失败；普通失败不抛出总步骤错误。
- `nrm` 在 global migration step 的第一项执行。安装成功后读取精确版本、配置 zz/taobao、保留既有 current source 并复验；任一环节失败先写 result，再让步骤失败。
- 普通 package 按稳定顺序逐个执行。`exitCode === 0` 即记为 `installed`；不再批量安装，也不再统一验证所有 bin。

### 3.2 Journal 与 runtime state

- `RunJournal` 增加 `globalPackageResults`。
- `ExecutionContext` 增加 package-result 事件；每完成一个 package 尝试就立即更新 journal，而不是等整个 migration step 结束。
- aggressive runtime 同时在内存中维护结果 map，供 fresh-shell 命令集合、Bun cleanup 和最终报告读取。
- 结果错误只保留经过清理的决定性摘要，不把整段 installer 输出或内部 JSON 直接打到普通终端。

### 3.3 来源去留

- `installed` 且 origins 中含 Bun：加入“可删除 Bun 副本”集合；cleanup 成功后报告“已由 Vite+ 承接，Bun 副本已删除”。
- Bun 来源 `failed/not-attempted`：不调用 `bun remove -g`，报告“原 Bun 副本保留”。
- npm/FNM 来源 `failed/not-attempted`：仍按用户已授权计划清理 FNM；如果 FNM cleanup 成功，报告“目标安装失败，原包已随 FNM 删除”；如果 cleanup 失败，则报告原目录可能仍在。
- Bun cleanup 或 manager cleanup 的逐项失败继续使 cleanup step 返回非零并进入 partial 状态，不回滚已经完成的 destructive cleanup。

## 4. `.nvmrc` / `.node-version`

新增 `ensureNodeVersionSymlink(cwd)`：

1. `.nvmrc` 不存在：不创建、不反向迁移，返回 `no-source`。
2. `.node-version` 已是相对链接 `.nvmrc`：返回 `unchanged`。
3. `.node-version` 是普通文件、错误 symlink 或 broken symlink：由既有 transaction backup 保存原状态，再原子替换。
4. 目标状态固定为 `.node-version -> .nvmrc`；不复制、规范化或改写 `.nvmrc` 内容。

实现使用同目录临时 symlink + `renameSync`，失败时删除临时入口。`createBackup/restoreBackup` 已能保留普通文件 mode 与 symlink target；对应 rollback 测试覆盖普通文件、错误链接和原本不存在三种状态。

Preview 增加 `projectDeclarationAction`，明确显示“保持正确软链”“把普通文件替换为软链”或“项目没有 .nvmrc，不修改”。

## 5. FNM launcher 与实际数据目录清理

`oldManagerPaths: string[]` 改为带类型的 cleanup targets：

```ts
interface OldManagerCleanupTarget {
  manager: 'nvm' | 'fnm'
  kind: 'launcher' | 'data'
  path: string
}
```

候选来源：

- manager executable 推导出的 `$HOME/.nvm` / `$HOME/.fnm` launcher root。
- snapshot 捕获的 `FNM_DIR`；当前环境应得到 `$HOME/.local/share/fnm` data root。
- 路径按 real absolute path 去重；同一路径同时承担 launcher/data 时只删除一次，Preview 合并标签。

data target 删除前必须同时满足：

- 等于 snapshot 捕获的 `FNM_DIR`，不是执行中重新读取的环境变量。
- absolute path 严格位于 real HOME 内，既不是 HOME 本身，也不越过 HOME。
- basename 为 `fnm`，目标及关键父级不是 symlink，目标 realpath 仍在 HOME 内。
- 具有 FNM data 结构：`node-versions` 目录，且 `aliases` 存在或目录中存在已识别 Node 安装。

launcher target 继续使用 HOME 直属 `.nvm/.fnm` allowlist。所有 target 只在 fresh-shell verify 成功后逐项校验和删除；危险 target 记录失败，不扩大到相邻目录。

## 6. PNPM_HOME 保留语义

本任务不删除或改写 Fish 的 `PNPM_HOME` block、`$PNPM_HOME/bin` 或目录。

Preview 在旧环境影响中固定说明：

- 这是旧 standalone pnpm 的安装入口，不属于 FNM Node 数据。
- Vite+ block 位于后方并 prepend，因此新 shell 中 `pnpm` 优先解析到 `~/.vite-plus/bin/pnpm`。
- 原环境变量、可执行文件与 fallback 路径仍保留；本次不清理。

fresh-shell verify 继续用真实 `command -v pnpm` 证明 Vite+ 优先级，不把“优先”写成“旧 provider 已删除”。

## 7. 输出收敛

### Preview

- conservative：`执行前下载并校验 N 个安装文件；全部准备成功后才修改环境。`
- aggressive：`确认后由 Vite+ 按步骤下载并验证；切换 PATH 前失败会停止并保留/恢复旧环境。`
- 删除 `资产门禁`、`consumer: none`、`global CLI provider: Vite+`。
- 基础工具逐项说明 npm/Corepack、pnpm、nrm 的目标来源；global section 使用“将尝试安装”“无法构造安装规格”“同名版本未选中”等中文动作。
- 成功迁移的 CLI 才写“由 Vite+ 提供”；失败项显示来源及 cleanup 后果。
- FNM launcher/data、PNPM_HOME 保留、`.node-version` symlink 动作分行展示。

### Snapshot

- proto 不再混入 manager 有效列表，单独写“检测到 legacy `~/.proto` 目录；不读取、不修改、不删除”。
- baseline 格式为 `fnm: node@24.15.0 / pnpm@10.12.4 / corepack=active`。
- 统一剥离 `fnm `、`node v` 等重复前缀。
- `packageManager` 普通输出截为 `pnpm@10.12.4`；`--verbose` 才保留 `+sha...` integrity。

### Legacy references 与 final report

- reference 先按 `file + line + action` 去重；`autoReplace` 显示“将自动移除”，其余显示“仅提示”。
- final report 增加逐包结果，区分 Vite+ 已承接、Bun 副本保留/删除、原 npm 包随 FNM 删除三种事实。
- journal 保留结构化内部字段；普通终端不输出 reason code 或 JSON blob。

## 8. 主要文件落点

- `src/types.ts`：candidate/result/origin/cleanup target/project action/journal contracts。
- `src/lib/migration/inventory.ts`：删除 engine/native 预判，只产出事实 inventory。
- `src/lib/migration/dedupe.ts`：改为 candidate builder；只处理规格可重建和同名版本选择。
- `src/lib/managers/vite-plus.ts`：default bootstrap 与逐包 global install 分离。
- `src/lib/migration/nvmrc.ts`、`src/lib/transaction/files.ts`：原子相对 symlink。
- `src/lib/plans/aggressive.ts`：nrm candidate、project action、FNM data target、PNPM_HOME 说明数据。
- `src/lib/plans/aggressive-runtime.ts`、`aggressive-execution.ts`：逐包结果、基础验证、结果驱动 cleanup。
- `src/lib/migration/cleanup.ts`：typed target 校验与 data-root safety。
- `src/lib/migration/references.ts`：reference 去重。
- `src/lib/output.ts`、`src/app.ts`：verbose snapshot、Preview 和最终逐包报告、journal event。
- `test/*.test.ts`：按对应单元补充回归。

## 9. 验证策略

- 单元覆盖：cowsay engine 不再参与；无 bin/native/bin conflict 仍尝试；逐项失败继续；nrm exact/default 与 critical failure；Bun success-only cleanup；npm failure + FNM deletion report。
- 文件覆盖：普通 `.node-version` 替换、正确/错误/broken symlink、backup rollback。
- cleanup 覆盖：`$HOME/.fnm`、`$HOME/.local/share/fnm`、symlink、HOME 外路径、伪造 data 结构、逐项失败继续。
- output 覆盖：基础工具归属、PNPM_HOME、下载说明、版本规范化、verbose integrity、proto、中文 package 动作、reference action 去重。
- 本任务执行 `pnpm lint:fix`、`pnpm typecheck`、`pnpm test:run`、`pnpm build`、CLI help/version、`git diff --check` 和静态残留审计。
- 按用户要求，不运行 `test/docker-e2e.sh`，不对真实 HOME 执行 aggressive。

