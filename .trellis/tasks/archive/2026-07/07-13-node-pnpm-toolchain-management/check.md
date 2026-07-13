# Check Plan: Node 与 pnpm 工具链统一管理

> 状态：待评审。本文件定义如何证明实现满足 `prd.md`；它不是当前测试结果。执行顺序见 `implement.md`。

## 1. Check 原则

- 每个结论必须指向命令、测试名、fixture 或隔离 E2E 报告，不能以“代码看起来正确”代替。
- 单元测试禁止访问真实网络、真实 HOME、真实 rcfile 和用户 manager 目录。
- 破坏性测试只允许 Docker、临时 HOME 或专用测试机；命令必须在报告中打印隔离根目录。
- 网络 check 同时验证 probe 与真实 consumer；curl 成功不能覆盖 Corepack/proto 失败。
- rollback check 使用故障注入覆盖每个 mutation 边界。
- `check.md` 记录计划；实际执行结果写入 task journal/最终报告，不把临时日志提交进仓库。

## 2. 基础门禁

```bash
pnpm typecheck
pnpm lint:fix
pnpm test:run
pnpm build
git diff --check
```

构建 smoke：

```bash
node dist/index.mjs --help
node dist/index.mjs --version
```

通过条件：全部 exit 0；lint 后无未预期代码改动；构建产物可执行但不提交。

## 3. 文档与静态一致性

### CK-DOC-01 三份事实源

- [ ] PRD 中 Node/pnpm 表与两份方案原稿完全一致。
- [ ] 网络策略不再包含“建设公司镜像”待决策；明确 Clash/VPN proxy 前提。
- [ ] 保守方案只检测五个基线 Node；激进 inventory 才扫描全部旧 Node。
- [ ] registry 首次默认 zz、后续不干预 current 的规则在四份文档一致。
- [ ] default：保守 24.15.0、激进 Current，且仅 initial/default 无效时设置。
- [ ] 四份文档一致要求只交付根命令，删除 `setup/network/bun/fnm/corepack/nrm/all`，不保留兼容层。

### CK-DOC-02 代码单一事实源

- [ ] 版本矩阵只在一个 source constant/manifest 定义。
- [ ] proxy allowlist、source URL、受管路径无跨模块重复常量。
- [ ] report/state/manifest 外部 payload 只有一个 decoder owner。
- [ ] main command 定义 `run()`，不定义 `subCommands`；`src/commands/` 不存在。

## 4. 单元测试矩阵

### CK-U01 manifest 与 SemVer

- [ ] 五组 pair 精确、唯一、排序稳定。
- [ ] 非精确版本、重复 Node、缺失 pnpm、非法 SemVer 拒绝。
- [ ] dedupe 选择本机最高 SemVer；prerelease 行为明确且稳定。
- [ ] `latest Current` 不进入静态 manifest。

### CK-U02 proxy parser 安全

合法输入：

- [ ] `HTTP_PROXY=http://127.0.0.1:7890`
- [ ] `export https_proxy=http://127.0.0.1:7890`
- [ ] 换行、分号、单双引号、尾随空白。
- [ ] `NO_PROXY=localhost,127.0.0.1,.corp.example`。
- [ ] 含认证、IPv6 host、HTTP/HTTPS/SOCKS URL；不被 consumer 支持的协议在 consumer gate 阶段明确失败。

恶意/非法输入：

- [ ] `$()`、反引号、管道、`&&`、`||`、重定向、source、函数定义。
- [ ] allowlist 外变量、重复冲突 key、缺 host/port、非法 scheme、控制字符。
- [ ] 合法与非法 assignment 混合时整体拒绝，不保留前半部分。
- [ ] parser 测试验证没有产生文件、进程或环境变量副作用。
- [ ] credential、token、URL query 在 human/JSON/verbose/Error 中均脱敏。

### CK-U03 network state

- [ ] DNS、connect timeout、TLS/CA、proxy auth、HTTP status、redirect loop 分类。
- [ ] `ready`：required probe/prefetch/integrity 全通过。
- [ ] `cached`：本次 required cache 的 URL/size/integrity 完整。
- [ ] `degraded`：仅 optional/fallback 失败。
- [ ] `blocked`：required probe、完整下载、checksum、依赖任一失败。
- [ ] partial file 不进入 cache；重试后仍按完整 checksum 判断。

### CK-U04 environment snapshot

- [ ] nvm shell function、fnm/proto binary、关键 env 和 PATH collision。
- [ ] zsh/bash/Fish rcfile 与 hook marker。
- [ ] `.nvmrc`、`.node-version`、packageManager、engines、devEngines。
- [ ] common snapshot 不出现表外 Node；aggressive inventory 能读取全部 Node。
- [ ] snapshot hash 在关键路径/配置变化后改变；陈旧 plan 被拒绝。

### CK-U05 Corepack 三态

- [ ] binary 不存在→missing。
- [ ] binary 存在但 pnpm 未指向 Corepack shim→installed-disabled。
- [ ] pnpm/pnpx 都由目标 Node Corepack shim 接管→active。
- [ ] 其他 Node 的 shim 或 PATH 前置 pnpm 不误判 active。
- [ ] capability probe 能区分 `prepare` 与 `install -g`，不按大版本猜测。

### CK-U06 plan/transaction

- [ ] prefetch 前存在 mutation/destructive step 时 plan validation 失败。
- [ ] phase 顺序不可逆；cleanup 只能位于 verified 之后。
- [ ] backup 使用原 bytes/mode；atomic write 不产生半文件。
- [ ] 用户并发修改时 rollback 不覆盖，输出人工 merge。
- [ ] journal 能区分 planned/prefetched/detached/installed/verified/cleaned/rolled-back。

### CK-U07 migration

- [ ] 排除 npm/corepack/pnpm。
- [ ] scoped package、多个来源、多个版本、非法版本。
- [ ] git/file/workspace/global link 只报告。
- [ ] engine/native/bin conflict 进入异常或冲突，不依赖安装顺序覆盖。
- [ ] 绝对 Node path 和复杂引用不生成自动修改 step。
- [ ] wrapper 对 Node script 固定绝对 Current；native/shell 不错误包装。

## 5. 集成测试环境

每个集成测试创建：

```text
TMP_HOME/
├── bin/                         # fake manager/tool binaries
├── .zshrc/.bashrc/.config/fish/config.fish
├── .nvm/ / .fnm/ / .proto/
├── .cache/nlab-node-env-init/
└── .local/state/nlab-node-env-init/
```

- PATH 只包含 fixture bin 与系统最小命令。
- fake binary 记录 argv/env/cwd 到测试日志并返回可配置 stdout/exit code。
- 所有 `HOME`、manager dir、npm prefix、PROTO_HOME 显式指向 TMP_HOME。
- 测试结束断言真实 HOME 的关键文件 mtime/hash 未改变。

### CK-I01 CLI 路由

- [ ] 无参数直接进入根交互流程；help/version 不触发 startup probe。
- [ ] 根命令的 mode/manager/provider/cleanup flags 解析正确。
- [ ] 缺 mode/provider/manager/cleanup authorization 时 exit 2，不猜默认。
- [ ] `--yes` 不选择 mode/provider，不授权删除。
- [ ] cancel exit 0 且无 journal mutation step。
- [ ] `setup/network/bun/fnm/corepack/nrm/all` 不出现在 help、路由或构建产物中；调用时按未知参数/命令失败，不触发旧副作用。

### CK-I02 startup network 交互

- [ ] 直连成功直接进入诊断。
- [ ] 直连失败→打开 VPN 后重新检测成功。
- [ ] 粘贴 env→仅 child env 可见→重试成功。
- [ ] 错误 proxy→显示分类→可重新输入，无固定次数。
- [ ] 非交互无有效 proxy→exit 3。
- [ ] prompt cancel→真实/临时 HOME 都无环境 mutation。

### CK-I03 staged consumers

- [ ] curl、npm、Corepack、Bun、proto 各自收到规范化 proxy env。
- [ ] curl 成功而 Corepack/proto 失败时仍 blocked。
- [ ] npm metadata 成功但 tarball redirect/optional package 失败时 blocked。
- [ ] prefetch cache 不修改用户 npm/pnpm/Corepack/proto active 配置。

## 6. 保守方案隔离 E2E

### 场景矩阵

| ID | 初始状态 | 关键断言 |
|---|---|---|
| S-E2E-01 | 无 manager | 安装 fnm；五组 pair；initial default=24.15.0 |
| S-E2E-02 | 仅 nvm | 复用 nvm；不安装 fnm；已有 default 保留 |
| S-E2E-03 | 仅 fnm | 复用 fnm；缺失 pair 补齐 |
| S-E2E-04 | nvm+fnm | 必须选择；未选择不写环境 |
| S-E2E-05 | 已有 proto | 不进入保守；转激进确认或取消 |
| S-E2E-06 | Corepack 混合 | active 用 Corepack，disabled 用该 Node npm |
| S-E2E-07 | Corepack 下载失败 | 不 disable、不 fallback npm；原 shim hash 不变 |
| S-E2E-08 | 已有 Bun | nrm provider 可选；Bun wrapper 不使用项目 Node 14/16 |
| S-E2E-09 | 无 Bun | 不安装 Bun；五个 Node 各自兼容 nrm |
| S-E2E-10 | 重跑 | pair/default/hook/source/provider 均幂等 |

### 每场景共同断言

- [ ] 只查询/处理五个基线 Node；表外 Node 目录、global package、default hash 不变。
- [ ] Node/pnpm 版本与 binary provider 逐组正确。
- [ ] `.nvmrc`/`.node-version` fixture 在新 zsh/bash/Fish 中自动切换。
- [ ] 无声明目录使用 manager default，不执行硬切。
- [ ] zz/taobao 存在；首次 current=zz；预先已有或用户后改 current 不变。
- [ ] 不删除 manager、Node 或全局 package。

## 7. 激进方案隔离 E2E

| ID | 初始状态/故障点 | 关键断言 |
|---|---|---|
| A-E2E-01 | nvm 多 Node/多 global | manifest 完整、最高 SemVer、排除正确 |
| A-E2E-02 | fnm + 有效 Bun global | 展示两 provider；选择被持久记录 |
| A-E2E-03 | 无 Bun global | 不提供创建 Bun；proto 或取消 |
| A-E2E-04 | prefetch 失败 | Corepack/hook/PATH/目录完全不变 |
| A-E2E-05 | detach 后 proto install 失败 | rollback 恢复旧 manager 与 Corepack |
| A-E2E-06 | proto config/verify 失败 | rollback；旧目录保留 |
| A-E2E-07 | 完整成功+拒绝清理 | proto 可用；partial；旧目录保留 |
| A-E2E-08 | 完整成功+确认清理 | 只删除预览 allowlist 路径；再次验证成功 |
| A-E2E-09 | 绝对 Node path | 报告文件/行号；不改不删；不阻塞 |
| A-E2E-10 | 重跑 complete/partial | 不重选 provider、不重置 default/runtime、不重复迁移 |

### 工具链断言

- [ ] proto 为锁定精确版本，telemetry=false。
- [ ] `~/.proto/shims` 在 `~/.proto/bin` 前；managed wrapper bin 在两者前且不含 node/pnpm 冲突。
- [ ] 五个 Node、三个 pnpm、解析出的 Current 均安装。
- [ ] 首次环境 default=Current；已有有效 proto default 保留。
- [ ] user 修改 default 后重跑不回改；固定 global runtime 保持原精确版本。
- [ ] auto-install 只在首次 shim 生成后开启。
- [ ] npm/pnpm shared-globals-dir 均开启。
- [ ] pnpm 由 proto 管理；项目 packageManager 声明可选择对应版本。
- [ ] 缺 pnpm 声明且 fallback 与基线不匹配时明确告警，不误报 pair 已建立。

### 全局 CLI 断言

- [ ] provider 目录只有一份标准 package 安装结果。
- [ ] Node script wrapper 的 runtime 路径固定到 Current 绝对 binary。
- [ ] 切换 Node 14/16/20/22/24 后，CLI 都可发现且 runtime 不变。
- [ ] native addon/engine 不兼容被报告，不能仅以 bin 存在判成功。
- [ ] 同名 bin conflict 不靠最后安装者覆盖。

## 8. 网络 fixture

使用本地 HTTP/HTTPS server、redirect server、显式 proxy 和 fake registry；真实上游只用于受控 smoke，不作为稳定单测。

| ID | 网络状态 | 预期 |
|---|---|---|
| N-01 | 国内源/海外源均可达 | startup 通过，plan ready |
| N-02 | 海外直连失败，proxy 成功 | prompt 后通过，所有 consumer 用 proxy |
| N-03 | proxy 端口拒绝 | proxy error，可重输 |
| N-04 | TLS 企业 CA | 提供受控 CA 后通过；不关闭校验 |
| N-05 | installer 200，asset 失败 | blocked |
| N-06 | 大文件中途断开 | partial 不缓存，blocked |
| N-07 | checksum/integrity 错 | blocked，无 mutation |
| N-08 | required cache 完整、网络后续断开 | cached |
| N-09 | 仅 optional fallback 失败 | degraded |
| N-10 | 完全离线且 cache 不完整 | blocked |

## 9. rollback 与故障注入

每个注入点执行前后记录 rcfile、manager config、Corepack shim、default、PATH marker、state hash：

- [ ] backup 创建失败：零 mutation。
- [ ] 第 N 个 Corepack disable 失败：已改项恢复，旧目录保留。
- [ ] rcfile atomic rename 失败：原 bytes 可读且 hash 不变。
- [ ] proto installer/plugin/Node/pnpm 任一步失败：旧环境恢复。
- [ ] global package 第 N 个安装失败：逐包结果可见；主流程不得误报完整成功。
- [ ] wrapper verify 失败：provider 内容保留供重试，active PATH 回滚。
- [ ] cleanup 删除部分失败：准确列出已删/未删，不声称自动恢复已删数据。
- [ ] rollback 时用户并发修改 rcfile：不覆盖，exit 5 + 人工 merge 指引。

## 10. 安全 check

- [ ] 搜索 source 中 `eval`、`bash -c`、字符串拼接 shell；每处必须证明输入可信或改为 argv 执行。
- [ ] 所有删除目标经过 realpath、HOME boundary、allowlist、禁止 `/`/HOME 根/nvm-fnm 空变量保护。
- [ ] symlink traversal：扫描、备份、删除不能越出 allowlist root。
- [ ] package/bin 名经过规范化，不能注入额外 argv。
- [ ] verbose 日志、RunError、journal、JSON report 均不泄露 credential/token。
- [ ] 禁止 `curl -k`、TLS reject disable、proto invalid cert 自动 fallback。
- [ ] cache archive 解压防 path traversal；checksum 在执行/解压前验证。

## 11. 平台验证

### 自动化

- [ ] Linux x64 glibc Docker：bash 全 E2E。
- [ ] Linux arm64（CI runner 或容器）：核心安装与 asset 选择。
- [ ] zsh/Fish fixture：hook/PATH/自动切换专项。

### 专用测试机

- [ ] macOS arm64：fnm/proto/Node 14 x64 compatibility、Rosetta 条件报告。
- [ ] macOS x64：asset 选择、shell、Corepack/npm 混合。
- [ ] Clash HTTP proxy 与系统 VPN 两条路径。

不具备某平台时必须标记“未验证”，不能从 Linux 单测推断 macOS 已通过。

## 12. 验收追踪

| PRD | 主要证据 |
|---|---|
| AC-C01/C02 | CK-U02、CK-I02、CK-I03、N-02/N-03 |
| AC-C03 | CK-U04、CK-U05 |
| AC-C04 | CK-I01 |
| AC-C05 | CK-U03、CK-U06、N-05~N-10、rollback |
| AC-C06 | S-E2E-08/09/10、A-E2E-02/03/10 |
| AC-S01~S07 | S-E2E-01~10 |
| AC-A01/A02/A07 | CK-U07、A-E2E-01/02/03/09 |
| AC-A03~A05 | A-E2E-04/05/06 + proto 工具链断言 |
| AC-A06/A09 | 全局 CLI 断言、A-E2E-10 |
| AC-A08 | A-E2E-07/08、cleanup fault injection |
| AC-Q01~Q04 | 单元矩阵、网络 fixture、平台验证、基础门禁 |

## 13. 最终 check 报告模板

```text
Commit / branch:
Platform matrix:
Quality gates:
Unit tests:
Integration tests:
Conservative E2E:
Aggressive E2E:
Network fixtures:
Rollback injections:
Security checks:
Unverified items:
Known limitations:
Verdict: PASS | PASS_WITH_LIMITATIONS | FAIL
```

`PASS` 要求所有 required acceptance 有证据；缺 macOS/arm64 等明确平台验证时最多为 `PASS_WITH_LIMITATIONS`，不得隐藏。
