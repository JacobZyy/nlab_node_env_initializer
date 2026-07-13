# Design: Node 与 pnpm 工具链统一管理

> 状态：待评审。需求见 `prd.md`，执行计划见 `implement.md`，验收计划见 `check.md`。

## 1. 设计原则

1. **先形成事实，再形成计划，再产生副作用**：detect 与 plan 必须纯读；完整资产门禁通过后才执行 mutation。
2. **一个状态模型，两套 plan builder**：网络、探测、shell、命令执行、日志、事务复用；保守/激进只负责生成不同计划。
3. **真实 binary 优先于版本推断**：Corepack、pnpm、manager、PATH 都以绝对路径和实际 shim 为准。
4. **显式 consumer 网络验证**：curl 成功不代表 Corepack/proto 成功；每个实际下载者独立检查。
5. **可恢复写操作**：修改前备份；受管 marker 原子写；破坏性删除最后执行并独立确认。
6. **不复制全局 package 目录**：标准 package 通过 package manager 重装；异常只报告。

## 2. CLI 路由

唯一交付入口：

```text
nlab-node-env-init [flags]
```

关键 flags：

```text
--mode conservative|aggressive
--manager nvm|fnm
--nrm-provider bun|node
--global-provider bun|proto
--cleanup-old-env
--yes
--verbose
```

- 主命令只定义 `run()`，不定义 `subCommands`；所有交互和非交互路径进入同一 orchestrator。
- 无参数直接启动网络检测和交互；`--help`、`--version` 由 citty 正常处理，不运行初始化流程。
- `--yes` 只确认已完整确定的安全步骤；不能填充 mode/provider/manager/删除授权。
- 删除测试用途的 `setup`、`network`、`bun`、`fnm`、`corepack`、`nrm`、`all` 子命令及其路由，不提供 compatibility alias 或迁移提示入口。

## 3. 模块边界

```text
src/
├── index.ts                         # shebang、根命令 flags、runMain
├── app.ts                           # 唯一 orchestrator：网络→诊断→选择→计划→执行
├── constants.ts                     # 静态 manifest、source、受管路径
├── types.ts                         # 公共 domain contracts
├── plans/
│   ├── conservative.ts              # 保守 ExecutionPlan builder
│   └── aggressive.ts                # 激进 ExecutionPlan builder
├── lib/
│   ├── run.ts                       # subprocess、超时、env、脱敏日志
│   ├── prompt.ts                    # select/confirm/text/cancel + 非交互校验
│   ├── detect.ts                    # 公共工具/PATH/基线探测
│   ├── shell.ts                     # rcfile、marker、备份、原子写、新 shell 验证
│   ├── corepack.ts                  # Corepack 三态、版本命令能力、enable/disable
│   ├── registry.ts                  # zz/taobao/nrm 配置
│   ├── network/
│   │   ├── proxy.ts                 # allowlist parser、规范化、脱敏
│   │   ├── probe.ts                 # 轻量 probe、错误分类
│   │   ├── assets.ts                # 动态资产清单
│   │   ├── prefetch.ts              # 下载/staged install/integrity
│   │   └── report.ts                # human/JSON
│   ├── managers/
│   │   ├── nvm.ts                   # 绝对路径执行、版本/global inventory
│   │   ├── fnm.ts                   # 安装、版本、default、hook
│   │   └── proto.ts                 # 安装、plugin、pin、shim、配置
│   ├── migration/
│   │   ├── inventory.ts             # 全局 package/source/bin 盘点
│   │   ├── dedupe.ts                # SemVer 最高版本与异常分类
│   │   ├── references.ts            # nvm/fnm 引用扫描与分类
│   │   └── wrappers.ts              # 固定 runtime wrapper
│   └── transaction/
│       ├── plan.ts                  # plan 校验和执行顺序
│       ├── journal.ts               # step 状态、重跑依据
│       └── backup.ts                # backup/restore/cleanup
└── test/
    ├── fixtures/                    # shell、manager、network、package manifests
    └── *.test.ts                    # 一个 lib 模块一个 test 文件
```

旧 `commands/` 全目录删除。旧 `install.ts`、`uninstall.ts`、`nvm.ts` 中可复用的纯逻辑迁入对应 adapter；不保留第二套安装入口。

## 4. 核心类型

```typescript
type SetupMode = 'conservative' | 'aggressive'
type NetworkState = 'ready' | 'cached' | 'degraded' | 'blocked'
type PlanPhase = 'prefetch' | 'backup' | 'detach' | 'install' | 'configure' | 'verify' | 'cleanup'

interface ToolchainPair {
  node: string
  pnpm: string
  legacy: boolean
}

interface ProxySession {
  source: 'process-env' | 'prompt'
  env: Record<ProxyEnvKey, string>
  redacted: Record<ProxyEnvKey, string>
}

interface EnvironmentSnapshot {
  platform: PlatformSnapshot
  shells: ShellSnapshot[]
  pathEntries: PathEntry[]
  managers: ManagerSnapshot[]
  baselineNodes: NodeSnapshot[]
  tools: ToolSnapshot[]
  projectDeclarations: ProjectDeclarations
  network: NetworkSessionSnapshot
}

interface AssetRequirement {
  id: string
  required: boolean
  consumer: 'curl' | 'npm' | 'corepack' | 'bun' | 'proto'
  source: 'node-mirror' | 'package-registry' | 'official-artifact' | 'official-plugin'
  url: string
  integrity?: IntegrityExpectation
}

interface PlanStep {
  id: string
  phase: PlanPhase
  description: string
  destructive: boolean
  execute(ctx: ExecutionContext): Promise<StepResult>
  rollback?: (ctx: ExecutionContext) => Promise<StepResult>
}

interface ExecutionPlan {
  mode: SetupMode
  snapshotId: string
  choices: UserChoices
  assets: AssetRequirement[]
  steps: PlanStep[]
  expected: ExpectedState
}
```

约束：

- 输入数据只在边界解码一次；commands 不自行 cast proxy/manifest/report payload。
- `ExecutionPlan` 生成后校验 phase 单调顺序，禁止 `prefetch` 前出现 mutation。
- plan 保存 snapshot hash；执行前环境已漂移则重新诊断/规划，不能执行陈旧计划。

## 5. 数据与受管目录

```text
~/.cache/nlab-node-env-init/<run-id>/      # 临时资产、staged package cache
~/.local/state/nlab-node-env-init/
├── state.json                             # provider、固定 Current runtime、受管路径
├── runs/<run-id>.json                     # 脱敏 execution journal
└── backups/<run-id>/                      # rcfile/config/manifest 备份
~/.local/share/nlab-node-env-init/bin/     # 固定 runtime wrappers
```

- 写文件使用临时文件 + rename；state/report payload 运行时解码并带 schema version。
- state 不保存 proxy/token；journal 只保存脱敏 URL 和错误分类。
- cache 完整性由 asset id、URL、size、checksum/integrity 共同判断，不能仅凭文件存在。
- cleanup 成功后可清临时 cache；备份至少保留到本次完成报告输出。

## 6. 总体状态机

```mermaid
stateDiagram-v2
    [*] --> StartupNetwork
    StartupNetwork --> StartupNetwork: 开启 VPN / 输入 proxy / 重试
    StartupNetwork --> Cancelled: 用户取消
    StartupNetwork --> Diagnose: 公共检测通过
    Diagnose --> ChooseMode
    ChooseMode --> Cancelled
    ChooseMode --> BuildPlan
    BuildPlan --> Preview
    Preview --> Cancelled
    Preview --> Prefetch
    Prefetch --> Blocked: required 失败
    Prefetch --> Execute: ready / cached / degraded
    Execute --> Verify
    Verify --> Rollback: 主流程失败
    Verify --> CleanupChoice: 主流程成功
    CleanupChoice --> Complete: 无破坏性清理或已确认清理
    CleanupChoice --> Partial: 用户拒绝激进清理
    Rollback --> Failed
```

`Cancelled` 无 mutation；`Blocked` 发生在 mutation 前；`Failed` 必须带 rollback 结果和人工恢复命令。

## 7. 网络设计

### 7.1 启动检测

1. 从 `process.env` 提取 proxy allowlist，形成初始 `ProxySession`。
2. 用 curl 执行小流量 GET/Range，检查 `zz`、npmmirror、GitHub、`nodejs.org`；curl 作为 bootstrap consumer，天然读取 proxy env。
3. 失败后显示分类错误；用户粘贴内容交给纯函数 parser。
4. parser 只接受 assignment/export token；遇到 `$()`、反引号、管道、重定向、未知 key 或非法 URL 整体拒绝。
5. 成功值规范化到大小写别名，merge 到本次 `ExecutionContext.env` 后重试。

### 7.2 计划门禁

- `AssetPlanner` 根据 mode、manager/provider、平台、缺失版本和迁移 package 构建清单。
- binary/archive 用 curl 下载到 run cache，使用官方 checksum/manifest 校验。
- npm/Corepack/Bun/proto 使用其真实命令在隔离 prefix/home/config 下验证；不改用户 active 配置。
- package staged install 必须覆盖传递依赖、optional dependency、native artifact 和 registry integrity。
- consumer 不支持当前 proxy 形态时直接 `blocked`，不能因 curl 成功降级。

### 7.3 source model

```typescript
interface SourceConfig {
  nodeMirror: 'https://npmmirror.com/mirrors/node/'
  packageRegistry: 'https://rcnpm.zhuanspirit.com/'
  protoNodeDistUrl: 'https://npmmirror.com/mirrors/node/v{version}/{file}'
  protoPnpmRegistryUrl: 'https://rcnpm.zhuanspirit.com'
  artifactPolicy: 'official-via-validated-network-session'
}
```

该模型替换含糊的单一 `--registry`。网络结果作为根流程内部 contract：plan、state、checks、proxyUsed、errors；所有 credential 脱敏。

## 8. 诊断设计

### 8.1 manager 与 Node

- nvm 是 shell function，使用 `$NVM_DIR`、目录和受控 shell 探测；fnm/proto 使用绝对 binary。
- common snapshot 只针对五个基线查询 manager inventory，不展示表外 Node。
- aggressive inventory 在选定后单独扫描全部旧 Node；结果不回流到保守报告。

### 8.2 Corepack 三态

每个目标 Node 通过 manager adapter 的绝对执行上下文检测：

1. `corepack` binary 是否存在。
2. `pnpm`、`pnpx` 解析到哪个路径。
3. 解析路径是否是该 Node 目录中由 Corepack 生成的 shim。
4. shim 执行后实际 pnpm 版本。

结果为 `missing`、`installed-disabled`、`active`。Corepack 命令能力通过隔离临时目录运行 `--help`/dry probe 探测 `prepare` 或 `install -g`，不按 Node 大版本硬编码。

## 9. 保守方案 plan

1. 选择/reuse manager；proto 存在时转激进确认。
2. 计划门禁预取 fnm（如需）、五组 Node、pnpm、兼容 nrm。
3. 安装 fnm（如需），但不触碰表外版本。
4. 写/复用 manager shell marker。
5. 对五组 pair：安装 Node→进入绝对上下文→按 Corepack 三态安装 pnpm→验证 pair。
6. 仅当 default 无效时设置 24.15.0。
7. 安装/复用 nrm：
   - Bun provider：生成受管 `nrm` wrapper，固定调用 Bun 与检测到的 nrm entry；验证 Node 14/16 场景。
   - Node provider：按兼容矩阵在每个目标 Node 安装精确 nrm 版本。
8. 合并 `zz`/`taobao` source；仅首次安装设置 current=`zz`。
9. 新 shell 验证自动切换、五组 pair、nrm 和 default。

任何单组 pair 失败记录为部分失败，但不切换其 Corepack provider；最终状态不得误报完整成功。

## 10. 激进方案 plan

### 10.1 inventory 与 provider

- 使用旧 manager 的绝对 npm 枚举全局 package；规范化 scoped package 和 SemVer。
- `npm/corepack/pnpm` 排除；非 registry source、非法版本、bin 冲突、engine/native 风险分类。
- 按 package name 选择本机最高 SemVer，保留所有来源证据。
- provider 选择必须先于 asset plan，因为 Bun/proto 的 staged install 链不同。

### 10.2 detach 与 proto 安装

- prefetch 全通过后备份 rcfile、旧 Corepack 状态、nrm/proto 配置、迁移 manifest。
- 先关闭每个旧 Node 的 Corepack pnpm/pnpx shim，再停用 nvm/fnm hook/PATH；目录保留。
- proto installer 锁定 `0.58.2`，使用 `--no-profile --yes`；profile 由本 CLI 受管，避免上游脚本写入未知 rcfile。
- proto 配置写入 `~/.proto/.prototools`：保留未知字段，更新受管 key；写前备份，写后由 proto 自身解析验证。
- 固定配置：telemetry=false；首次安装阶段 auto-install=false，shims 完成后才设 true；npm/pnpm shared-globals-dir=true；Node dist-url=`https://npmmirror.com/mirrors/node/v{version}/{file}`；pnpm registry-url=`https://rcnpm.zhuanspirit.com`（无尾 `/`）。
- `node_depman_tool 0.18.1` 对 pnpm 10.12.4 注入的 shared globals 环境变量不被 pnpm 读取；初始化器执行 pnpm global mutation 时显式传 `--global-dir` 与 `--global-bin-dir`，并验证实际落盘位置。
- 先安装 Node/pnpm 各精确版本并生成 shim，再开启 auto-install。
- PATH 顺序：受管 wrapper bin → `~/.proto/shims` → `~/.proto/bin` → 其他 global bin。

proto 官方文档确认：shims 每次执行时做版本检测；auto-install 依赖已生成的 shim；HTTP client 支持 `HTTP_PROXY`/`HTTPS_PROXY`；global package 可通过 `shared-globals-dir` 统一到 Node globals 目录。技术实现以锁定的 proto 版本实测为准。

### 10.3 Current 与全局 CLI

- 从 npmmirror Node index 读取与官方 schema 一致的数据，过滤稳定版本中 `lts === false`，按 SemVer 取最高值，记录为精确 Current。
- Current 在 detach 前进入 asset gate；首次 proto 环境用 `proto pin --to global node <version>` 设为 default，已有有效 default 不覆盖。
- proto provider 用该精确 Node 对应 npm 重新安装 dedupe manifest。
- Bun provider 继续 Bun global，只补齐/升级到本机已存在的最高版本；proto shared globals 仍开启但不重复安装。
- wrapper manifest 记录 package、bin、provider、entry、runtime 精确路径和 checksum。Node script wrapper 直接 exec 固定 Current binary；不得依赖当前 `node`。

### 10.4 引用扫描与清理

- scanner 只遍历 allowlist 根目录并排除 `.git`、`node_modules`、cache、manager data。
- 分类器只自动改写严格匹配的 init/use/exec；绝对 Node 路径和复杂脚本输出 warning evidence。
- verify 失败按 backup restore shell、Corepack 状态和脚本；旧目录仍可用。
- verify 成功后独立 cleanup plan 删除已展示的 nvm/fnm 目录和残留 shim；拒绝则 `partial`。

## 11. shell 与事务

- marker 以 concern 区分：network 不写 marker；conservative-manager、proto、managed-globals 各自独立。
- 修改前保存原始 bytes、mode、mtime；临时文件与目标同目录，fsync 后 rename。
- rollback 只恢复本 run 实际修改且 snapshot hash 匹配的文件；若用户并发修改则停止自动覆盖并输出人工 merge 指引。
- 激进事务 journal 的可恢复边界为：`backup-created`、`old-detached`、`proto-installed`、`verified`、`old-cleaned`。
- 删除旧目录没有自动 rollback；因此只允许在 `verified` 后独立确认。

## 12. 错误与退出码

| 场景 | 退出码 | 行为 |
|---|---:|---|
| 用户取消 | 0 | 无写入或保留已明确接受的 partial 状态 |
| 参数缺失/非法 | 2 | 输出具体缺失选择 |
| 网络 blocked | 3 | mutation 前退出 |
| 执行失败且 rollback 成功 | 4 | 输出原状态已恢复 |
| 执行失败且 rollback 不完整 | 5 | 输出逐项人工恢复命令 |
| 完整成功 | 0 | 输出摘要 |
| 激进方案拒绝最终删除 | 0 | 输出 partial 状态 |

`FailureList` 扩展为带 `phase`、`code`、`cause`、`rollback` 的结构；日志不打印 proxy credential、registry token 或完整 Authorization。

## 13. 兼容与取舍

- 不依赖 Corepack 统一版本管理；保守方案尊重其逐 Node 现状，激进方案明确关闭。
- proto shared globals 只统一目录，不固定 Node runtime，因此仍需要 wrapper。
- 不修改用户项目文件来补全 Node/pnpm 关系；通过 fixture 验证已有开放声明。缺少 pnpm 声明时使用 proto global pnpm fallback，并在基线 Node 与 fallback 不匹配时明确告警，不伪装成已建立关系。
- proto 是外部快速演进工具：实现前锁定精确版本，并跑 compatibility spike；未通过不得进入 destructive migration。

## 14. 官方依据

- [proto install](https://moonrepo.dev/docs/proto/install)：精确版本、`--no-profile`、官方发布方式。
- [proto configuration](https://moonrepo.dev/docs/proto/config)：global config、auto-install、telemetry、proxy、shared globals、URL rewrite。
- [proto workflows](https://moonrepo.dev/docs/proto/workflows)：shim/bin PATH 和运行时版本检测。
- [proto supported tools](https://moonrepo.dev/docs/proto/tools)：Node/pnpm detection sources 与 globals 目录。
- [proto activate](https://moonrepo.dev/docs/proto/commands/activate)：shell activation 与 config mode 行为。
