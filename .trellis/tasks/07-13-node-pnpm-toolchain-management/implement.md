# Implement Plan: Node 与 pnpm 工具链统一管理

> 状态：待评审，不得据此直接开始实现。需求见 `prd.md`，技术设计见 `design.md`，验收见 `check.md`。

## 1. 执行纪律

- 用户批准四份规划文档后才能运行 `task.py start`。
- Phase 2 开始先加载 `trellis-before-dev`，再读取本任务四份文档和三份 research 原稿。
- inline mode 由主会话实现/check，不派发 implement/check sub-agent。
- 每阶段保持可构建、可测试；禁止一次性重写全部 CLI 后再补测试。
- 真实环境破坏性 E2E 只在 Docker/临时 HOME/专用测试机运行，不在开发者 HOME 运行。
- 每阶段结束执行相关测试；阶段 11 执行全量门禁。

## 2. 全量质量门禁

```bash
pnpm typecheck
pnpm lint:fix
pnpm test:run
pnpm build
```

构建后补充：

```bash
node dist/index.mjs --help
node dist/index.mjs --version
```

## 3. 阶段 0：外部兼容性 spike

**目标**：先验证最可能推翻设计的外部行为，不修改用户环境。

- [x] 选择并记录精确 proto 版本 `0.58.2`；不得使用 `latest` 作为实现常量。
- [ ] 在临时 HOME/容器验证该版本：
  - [x] 官方 installer 支持精确版本、`--no-profile --yes`。
  - [x] `HTTP_PROXY`/`HTTPS_PROXY` 能覆盖 binary、plugin、Node versions API 请求。
  - [x] Node `dist-url`、pnpm `registry-url` 的真实 key 与行为。
  - [x] npm/pnpm `shared-globals-dir` 的实际目录与命令改写；pnpm 10.12.4 需显式 global 参数。
  - [x] shims 的 `.nvmrc`、`.node-version`、`packageManager`、`engines`、`devEngines` detection。
  - [x] `proto pin --to global`、精确版本安装、auto-install 首次 shim 限制。
- [x] 验证 Bun global nrm 的 entry 与 shebang；确认仍需固定 runtime wrapper。
- [x] 验证 Node 14/16 可运行的 `nrm@1.3.1`，形成兼容表。
- [x] 结果写入 `research/proto-0.58.2-spike.md`，并按实测修正 design。

**检查点**：不写真实 HOME；spike 结论能直接回答 design 中全部“以锁定版本实测为准”。

## 4. 阶段 1：domain contracts 与静态 manifest

**目标**：建立单一事实源，后续模块不得重复定义状态。

### 修改

- [ ] 重构 `src/types.ts`：`SetupMode`、snapshot、Corepack 三态、proxy、asset、plan、step、journal、report、exit code。
- [ ] 重构 `src/constants.ts`：五组 `TOOLCHAIN_MATRIX`、source config、受管目录、marker、proxy allowlist、锁定 proto/nrm 兼容版本。
- [ ] 为所有外部 JSON/TOML/command output 定义 decoder/normalizer；禁止 commands 内联 cast。
- [ ] 增加 manifest 不变量：Node/pnpm 精确 SemVer、Node 唯一、pnpm 映射完整、legacy 标记正确。

### 测试

- [ ] `test/manifest.test.ts`：五组精确映射、重复/非法输入拒绝、Current 不进入静态表。
- [ ] `test/types.test.ts` 或对应 owner 测试：report/state schema version 与 decoder。

### Gate

- [ ] typecheck、lint、相关单测通过。

## 5. 阶段 2：安全 proxy session 与启动网络检测

**目标**：先实现 CLI 的公共前置门禁。

### 修改

- [ ] 新建 `src/lib/network/proxy.ts`：allowlist tokenizer/parser、URL 校验、大小写规范化、脱敏。
- [ ] 新建 `src/lib/network/probe.ts`：curl GET/Range、超时、redirect、DNS/connect/TLS/proxy/HTTP 分类。
- [ ] 新建 `src/lib/network/report.ts`：human/JSON schema、credential redaction。
- [ ] 扩展 `src/lib/run.ts`：per-run env、stream/capture、timeout、命令参数脱敏；不得打印完整 proxy URL credential。
- [ ] 新建启动交互：重检、粘贴、取消；非交互失败直接返回 exit 3。

### 测试

- [ ] `test/proxy.test.ts`：export/plain/multiline/semicolon、大小写、NO_PROXY、认证、IPv6、非法协议。
- [ ] 拒绝 `$()`、反引号、管道、重定向、unknown key、混合合法/非法输入；证明没有执行副作用。
- [ ] `test/network-probe.test.ts`：redirect、timeout、TLS、proxy 失败分类；mock subprocess，不访问真实网络。
- [ ] `test/network-report.test.ts`：JSON schema、URL/token/credential 脱敏。

### Gate

- [ ] AC-C01、AC-C02 的单元层证据完成。

## 6. 阶段 3：只读环境 snapshot

**目标**：所有方案基于同一不可变 snapshot 规划。

### 修改

- [ ] 重构 `src/lib/detect.ts`：tool path/version/source、PATH collision、关键 env、project declaration。
- [ ] 新建 manager adapters：nvm/fnm/proto 绝对路径探测与基线查询。
- [ ] 新建 `src/lib/corepack.ts`：逐 Node Corepack 三态、shim ownership、命令能力探测。
- [ ] 扩展 `src/lib/shell.ts`：zsh/bash/Fish rcfile/hook/marker 只读分析。
- [ ] common snapshot 只查询五个基线 Node；aggressive full inventory API 独立暴露。
- [ ] snapshot canonical serialize + hash；plan 执行前检测漂移。

### 测试

- [ ] fixture 覆盖无 manager、nvm、fnm、proto、nvm+fnm、PATH 抢占。
- [ ] 每个基线 Node 覆盖 Corepack missing/installed-disabled/active。
- [ ] 表外 Node fixture 证明 common report 不枚举；aggressive inventory 能读取。
- [ ] zsh/bash/Fish hook 与 project declarations fixture。

### Gate

- [ ] AC-C03 通过；测试不得读取真实 HOME。

## 7. 阶段 4：asset planner、prefetch 与 transaction engine

**目标**：形成“计划先于副作用”的基础设施。

### 修改

- [ ] 新建 `network/assets.ts`：按 mode/platform/manager/provider/缺失项生成 required/optional 清单。
- [ ] 新建 `network/prefetch.ts`：curl binary/archive、SHA-256；npm/Corepack/Bun/proto staged consumer 验证。
- [ ] 实现 cache manifest：URL、size、checksum/integrity 全部匹配才算 cached。
- [ ] 新建 `transaction/plan.ts`：phase 顺序、destructive step 校验、snapshot hash。
- [ ] 新建 `transaction/journal.ts`、`backup.ts`：atomic state、run journal、backup/restore。
- [ ] 扩展 Failure 模型与 exit code；保留 `FailureList` 的汇总体验。

### 测试

- [ ] asset plan 对保守 reuse fnm/new fnm、激进 Bun/proto provider 输出不同清单。
- [ ] partial download、checksum mismatch、package integrity、optional failure、完整 cache。
- [ ] plan 在 prefetch 前含 mutation 时拒绝；snapshot 漂移拒绝执行。
- [ ] backup/restore、并发文件修改不覆盖、journal crash recovery。

### Gate

- [ ] AC-C05、AC-Q03 的核心自动化证据完成。

## 8. 阶段 5：保守方案

**目标**：完整交付保守模式，暂不接激进迁移。

### 修改

- [ ] 实现 `plans/conservative.ts`：manager 决策、资产、steps、expected state。
- [ ] fnm 官方安装使用锁定策略和本次 proxy session；Node 安装显式传 npmmirror。
- [ ] nvm/fnm adapter 提供 `install/use/default/exec`，全部使用绝对 binary/受控 env。
- [ ] 对五组 pair 按 Corepack 三态执行 Corepack 或目标 Node npm global。
- [ ] Corepack 命令由 capability probe 选择；失败只重试网络，不换 provider。
- [ ] shell marker 幂等写入并支持 rollback；复用有效现有 hook。
- [ ] nrm Node provider 使用兼容表；Bun provider 生成固定 Bun wrapper。
- [ ] nrm source merge：补齐 zz/taobao，已有 current 不变，首次 current=zz。
- [ ] default 只在缺失/失效时设 24.15.0。

### 测试

- [ ] plan tests 覆盖 manager 组合、proto route、Corepack/npm 混用、default 保留。
- [ ] shell/registry/wrapper 幂等测试。
- [ ] Docker E2E：fresh、only-nvm、only-fnm、nvm+fnm、已有 proto route、重复运行。
- [ ] 五组 fixture 验证 Node/pnpm/path/provider；表外 Node 前后快照一致。

### Gate

- [ ] AC-S01 至 AC-S07 全部具备证据。

## 9. 阶段 6：激进 inventory、dedupe 与引用分类

**目标**：先交付纯读迁移计划，不停用旧环境。

### 修改

- [ ] `migration/inventory.ts`：扫描 nvm/fnm 全部 Node、绝对 npm、package source、bin、default。
- [ ] `migration/dedupe.ts`：排除 npm/corepack/pnpm；SemVer 最高版本；异常/engine/native/bin conflict。
- [ ] 检测有效 Bun global 方案并构建 provider preview。
- [ ] `migration/references.ts`：allowlist roots、excludes、init/use/exec/absolute/complex 分类。
- [ ] 生成可序列化迁移 manifest 和人类预览。

### 测试

- [ ] scoped package、多 manager 多版本、prerelease、非法版本、git/file/link/workspace。
- [ ] 同名 bin、native addon、engine mismatch。
- [ ] 绝对 Node path 和复杂脚本只 warning，不产生 mutation step。
- [ ] scanner 不越过 allowlist，不进入 `.git`、`node_modules`、cache、manager data。

### Gate

- [ ] AC-A01、AC-A02、AC-A07 的纯读证据完成。

## 10. 阶段 7：proto adapter 与激进基础工具链

**目标**：完成可回滚的旧链路 detach→proto install→toolchain verify。

### 修改

- [ ] `managers/proto.ts`：锁定版本 installer、plugin/config compatibility check、install/pin/run/status。
- [ ] proto installer 锁定 `0.58.2`，使用 `--no-profile --yes`；proxy env 继承 NetworkSession。
- [ ] 受管更新 global `.prototools`：backup、保留未知字段、atomic write、proto parse validation。
- [ ] 配置 telemetry、auto-install、dist-url 模板、无尾斜杠 registry-url、npm/pnpm shared globals；pnpm global mutation 显式传 shared global 目录参数。
- [ ] 从 npmmirror index 解析最新 Current 精确版本并在 detach 前门禁。
- [ ] 安装五个 Node、三个 pnpm、Current；生成 shim 后启用 auto-install。
- [ ] 备份并关闭旧 Corepack pnpm/pnpx；停用 nvm/fnm hook/PATH，目录保留。
- [ ] 新 shell 验证 proto PATH、default、项目 detection、pnpm provider 和五组关系 fixture。
- [ ] 失败执行 rollback，恢复 rcfile/Corepack/旧 PATH。

### 测试

- [ ] proto config merge/comment/unknown-field fixture；重复运行不重置 user default。
- [ ] Current resolver 排除 LTS、非法/空 index、网络漂移。
- [ ] fault injection：detach 后 proto 安装失败、配置失败、verify 失败；旧环境恢复。
- [ ] Docker/专用 fixture 验证 shims、auto-install、声明 detection。

### Gate

- [ ] AC-A03、AC-A04、AC-A05 完成。

## 11. 阶段 8：全局 CLI 迁移与固定 runtime wrapper

**目标**：解决切 Node 后全局命令消失/换 runtime。

### 修改

- [ ] `migration/wrappers.ts`：解析 bin 类型；Node script 生成固定 Current wrapper；native/shell 保持原执行。
- [ ] proto provider 用固定 Current 的绝对 npm + zz 重装 dedupe manifest。
- [ ] Bun provider 只补齐/升级到本机最高已装版本，不查询 latest。
- [ ] managed bin PATH 权威顺序与 bin conflict 拦截。
- [ ] wrapper manifest 写入 state；runtime/provider/default 各自独立，重跑不漂移。
- [ ] nrm 迁移/补装与 zz/taobao/current 保留。

### 测试

- [ ] Node script/native/shell/missing entry/native addon fixture。
- [ ] 切五个 Node 后 wrapper 仍调用同一 Current 绝对 binary。
- [ ] provider 切换必须重新预览，不能静默复制/重复安装。
- [ ] user 改 proto default 后 wrapper runtime 不变。

### Gate

- [ ] AC-A06、AC-A09 完成。

## 12. 阶段 9：激进清理、恢复与幂等

**目标**：完成独立破坏性确认和最终状态。

- [ ] 展示 nvm/fnm 待删路径、残留 shim、大小、不可回滚影响。
- [ ] 仅 `verified` journal 可生成 cleanup plan。
- [ ] 交互独立确认；非交互要求 `--cleanup-old-env`，普通 `--yes` 无效。
- [ ] 拒绝清理返回 exit 0 + partial；不删除目录。
- [ ] 同意后删除 allowlist 中精确路径，再验证 PATH/工具链。
- [ ] 删除中途失败输出未删/已删项；不得声称可自动恢复已删数据。
- [ ] 重跑识别 partial、complete、rollback-required，不重复迁移。

### Gate

- [ ] AC-A08 和破坏性路径测试完成。

## 13. 阶段 10：唯一根入口集成

- [ ] 新建 `src/app.ts`，接入 startup network、snapshot、selection、plan、execute、report。
- [ ] `src/index.ts` 只定义根命令 flags 与 `run()`；禁止定义 `subCommands`。
- [ ] 实现全部非交互参数校验和 exit code。
- [ ] 删除整个 `src/commands/` 及 `setup`、`network`、`bun`、`fnm`、`corepack`、`nrm`、`all` 的注册、参数和旧编排逻辑；不保留 alias 或迁移提示入口。
- [ ] 更新 help、版本、README/docs/toolchain-intro.html 的用户入口说明。
- [ ] smoke test 覆盖 no args、help、version、交互、非交互 flags、非法组合、cancel；任意位置参数式测试入口均失败。

### Gate

- [ ] AC-C04、可观测性、唯一根入口 smoke 和所有 subcommand 不存在性检查通过。

## 14. 阶段 11：全量 check、spec 与收尾

- [ ] 严格执行 `check.md` 全部自动化项；隔离 E2E 保存报告。
- [ ] `pnpm typecheck`、`pnpm lint:fix`、`pnpm test:run`、`pnpm build` 全通过。
- [ ] `git diff --check`；确认未提交 `dist/`、cache、真实 HOME 备份或 credential。
- [ ] 更新 `.trellis/spec/backend/`：目录、错误、日志、质量、transaction/network contracts。
- [ ] 更新 AGENTS.md 模块组织、CLI 入口、安装策略和质量门禁说明。
- [ ] 若实施中形成可复用约定，使用 `trellis-update-spec` 写回；不把一次性实现细节写入 spec。
- [ ] 最终 check 发现需求缺陷时回到 planning 修订四份文档，不用代码绕过。

## 15. 高风险文件与回滚点

| 范围 | 风险 | 必须完成的回滚点 |
|---|---|---|
| `src/index.ts` / `src/app.ts` | 根流程未执行/重复执行、测试入口残留 | root smoke；所有 subcommand 不存在性测试 |
| proxy parser | shell injection、credential 泄漏 | 纯 parser fuzz/恶意 fixture；日志 snapshot |
| shell rcfile | 用户终端失效 | byte backup、atomic rename、并发 hash 检查 |
| Corepack | pnpm/pnpx 消失 | 逐 Node shim snapshot + restore command |
| proto config | 覆盖用户 `.prototools` | 保留未知字段、backup、proto 自解析验证 |
| global wrapper | 命令递归/错误 runtime | 绝对 target、loop detection、五 Node E2E |
| nvm/fnm cleanup | 不可恢复数据删除 | verified gate + 独立确认 + exact allowlist |

## 16. 开始实现前清单

- [ ] 用户审阅并批准 `prd.md`、`design.md`、`implement.md`、`check.md`。
- [ ] 四份文档不存在阻塞开放问题，且“只交付根命令”决策已同步。
- [ ] proto/nrm compatibility spike 允许进入实现；若 spike 必须写代码才能完成，只允许在临时实验分支/临时 HOME 中进行非产品原型。
- [ ] 执行 `python3 ./.trellis/scripts/task.py start 07-13-node-pnpm-toolchain-management`。
- [ ] 加载 `trellis-before-dev` 后开始阶段 1；阶段 0 作为实现前技术 gate 先执行。
