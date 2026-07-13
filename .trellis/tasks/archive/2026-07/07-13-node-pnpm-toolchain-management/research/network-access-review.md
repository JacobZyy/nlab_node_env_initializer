# 网络处理方案原稿

> 状态：讨论稿；实测日期：2026-07-13。本文是网络处理基础事实源，与保守/激进方案原稿并列；讨论期间先维护三份原稿，PRD/design 后续统一收敛。

## 1. 文档定位

- 网络处理是保守、激进方案的公共前置能力，不自行决定用户选择哪套方案。
- 当前落地与验证范围为 macOS/Linux；Windows native 网络链路不在本轮方案内。
- CLI 启动时先执行公共连通性检测；通过后才进入环境诊断和方案选择。用户明确选择方案及必要 provider 后，再按实际执行计划生成完整网络检查项。
- 网络轻量 probe 默认只读；prefetch/verify 只写临时或受管 cache，不修改 shell、default、Corepack、nvm/fnm active PATH。
- 两套方案都不会为了网络检测安装 Bun；只有用户机器已存在有效 Bun provider 时，才检查 Bun 对应 package registry 链。
- 当前代码没有独立网络层，下载散落在 curl、Homebrew、Bun/Corepack 调用中；现有 `run()`、`FailureList`、`CliContext` 可作为执行和汇总基础。
- 当前 `--registry` 未真正统一覆盖安装源，也混淆了不同概念。后续 source model 必须至少拆分：
  - `nodeMirror`：Node index、archive、checksum。
  - `packageRegistry`：pnpm、nrm、迁移 package 与传递依赖。
  - `artifactSource`：fnm、proto、可选 Bun binary 的官方发布源。
  - `pluginSource`：proto Node/pnpm WASM plugins 的官方发布源。
  - `proxy` / `rootCA`：本次子进程网络环境。

## 2. 结论

本方案不承诺“国内网络、无代理”可用，也不建设公司 binary/plugin 镜像。产品前提是：用户能够开启 Clash/VPN，并在需要时向 CLI 提供其生成的 proxy 环境变量。

- npm package 与服务器基线 Node 发行包已有可用国内路径：`zz`、npmmirror 在当前网络直连成功。
- 保守方案复用已有 nvm/fnm 时，核心版本预装可走国内源；全新机器安装 fnm 仍依赖 GitHub Release。
- 激进方案同时依赖 proto binary、proto 的 Node/pnpm WASM plugin、GitHub Release 和 `nodejs.org` 版本 API；只配置 Node mirror 与 npm registry 不够。
- 当前代理 `http://127.0.0.1:7890` 下，上述海外端点可达，可作为交互与验证样例，不能硬编码为所有用户的默认地址。
- 完整离线只适用于资产已缓存且版本已安装的后续切换；首次初始化不能假设缓存存在。

因此 CLI 启动时必须先检测网络。海外必需端点不可达时，暂停后续流程，提示用户开启 Clash/VPN，并提供以下交互：

1. 重新读取当前进程已有 proxy 环境变量并检测。
2. 粘贴 Clash 提供的 proxy 环境变量，安全解析后仅注入本次 CLI 与子进程，再检测。
3. 取消并退出；退出前不修改用户环境。

只有启动检测通过，才允许进入环境诊断和方案选择。后续计划门禁仍可在网络临时失效时识别完整 cache。公司镜像不属于当前方案。

## 3. 当前机器实测

测试同时覆盖当前代理和移除 `http_proxy`、`https_proxy`、`all_proxy` 后的直连。单机结果不是可用性 SLA，但能证明当前链路存在真实断点。

| 端点/资产 | 用途 | 国内直连结果 | 当前代理结果 | 判定 |
|---|---|---:|---:|---|
| `https://rcnpm.zhuanspirit.com/` | pnpm、nrm、迁移包 | 200 | 200 | 可作为 package registry 主源 |
| `https://registry.npmmirror.com/` | `zz` 公共包 tarball、taobao 源 | 200 | 200 | 当前可达 |
| `https://npmmirror.com/mirrors/node/` | Node index、checksum、发行包 | 200 | 200 | 五个基线版本实测可达 |
| `https://fnm.vercel.app/install` | fnm installer | 连接重置 | 200 | 入口不稳定，且后续仍下载 GitHub Release |
| `https://moonrepo.dev/install/proto.sh` | proto installer | 200 | 200 | 只代表脚本入口可达，binary 仍来自 GitHub Release |
| `https://bun.sh/install` | 可选 Bun 子命令 | 200 | 200 | binary 仍来自 GitHub Release；不属于两套新方案必装项 |
| `https://github.com/` / GitHub assets | fnm、proto、Bun、proto plugins | TLS/连接失败 | 200 | 无代理不能保证 |
| `https://nodejs.org/.../index.json` | proto Node 版本解析 | TLS 证书域名错误 | 200 | 激进方案无代理阻塞点 |
| `https://registry.npmjs.org/` | Corepack/proto 默认 pnpm 源 | SSL/连接失败 | 200 | 必须改为 `zz`，不得依赖默认源 |

额外验证：

- `zz` 可读取 `pnpm@7.4.1`、`pnpm@9.7.0`、`pnpm@10.12.4` 和 `nrm@2.1.0` metadata。
- proto 默认构造的 `https://rcnpm.zhuanspirit.com/pnpm/-/pnpm-<version>.tgz` 三个精确版本均直连 200。
- npmmirror 上五个基线版本的 `SHASUMS256.txt` 均直连 200。
- 当前 macOS/arm64 对应资产中，Node 14 使用 darwin-x64，Node 16/20/22/24 使用 darwin-arm64；五个 tar.xz 均直连 200。

## 4. 实际下载链

### 4.1 保守方案

```text
无 Node 管理器
  fnm.vercel.app installer
    GitHub Release: fnm binary

nvm/fnm install Node
  默认: nodejs.org
  方案指定: npmmirror Node mirror

Corepack 预装 pnpm
  默认: registry.npmjs.org
  方案指定: COREPACK_NPM_REGISTRY=zz

npm install -g pnpm/nrm
  方案指定: --registry=zz
```

保守方案唯一必经海外 bootstrap 是“空机器安装 fnm”。已有 nvm/fnm 时可以绕开。Bun 仅在已存在时作为 nrm provider 候选，不为新方案主动安装。

### 4.2 激进方案

```text
moonrepo.dev proto installer
  GitHub Release: proto binary

proto builtin Node/pnpm plugin
  GitHub Release: node_tool.wasm / node_depman_tool.wasm

Node 版本列表
  node_tool.wasm 内部固定请求 nodejs.org/download/release/index.json

Node archive/checksum
  默认: nodejs.org
  可通过 [tools.node].dist-url 改为 npmmirror

pnpm 版本列表与 tarball
  默认: registry.npmjs.org
  可通过 [tools.pnpm].registry-url 改为 zz
```

proto `url-rewrites` 可重写 plugin、archive、tool download/checksum URL，但不能安装尚不存在的 proto 自身。当前 Node plugin 的版本列表请求发生在 WASM host request 内，也不经过 proto 的 download URL rewrite；仅设置 `dist-url` 无法改掉 `nodejs.org` 版本 API。

激进方案通过本次 CLI 会话中的有效 Clash/VPN proxy 访问 proto binary、WASM plugins 与 Node versions API；不以实现无代理国内直连为目标。

## 5. 网络策略

### 5.1 网络门禁

任何 shell、Corepack、nvm/fnm active PATH 修改前：

1. 根据用户选择和当前环境计算完整资产清单，包括 npm package 的传递依赖与平台相关可选包。
2. 先执行轻量 probe：检查 DNS、TLS、入口、redirect 最终 host、checksum/metadata host、代理路径与耗时；不能只测 installer URL 或 ICMP ping。
3. 再执行 prefetch/verify：binary/archive 下载到临时 cache 并校验官方 checksum/manifest 中的 SHA-256；npm package 通过临时 prefix/staged install 物化完整 package-manager cache，并校验 registry integrity。
4. 分别验证实际 consumer：curl installer、Node/Corepack、npm/Bun registry 与 proto HTTP client。单一 fetch 客户端成功不代表整条链可用。
5. 全部必需资产成功后，才进入旧环境停用与安装阶段。
6. 任一必需资产失败，停止且不改旧环境；输出目标 URL、代理状态、证书状态和重试命令。

判定状态：

- `ready`：必需源、完整资产和 integrity 全部通过。
- `cached`：网络不可用，但本次计划所需 cache 完整。
- `degraded`：主源可用，仅可选/fallback 源失败。
- `blocked`：必需源、完整下载、传递依赖或 integrity 任一失败。

轻量 probe 只负责快速报错，不能作为安装授权。历史上已出现 installer 可访问但大文件下载中途失败，因此必须以 prefetch/verify 作为最终门禁。

### 5.2 源优先级

- npm packages：只显式使用 `zz`。`zz` 返回的公共包 tarball 可重定向 npmmirror；验证必须跟随并记录最终 host。
- Node archive/checksum：使用 `https://npmmirror.com/mirrors/node/`；通过本次命令环境传入 nvm/fnm，不依赖用户已有配置。
- fnm/proto/plugin binary：通过已验证的 Clash/VPN proxy 访问官方发布源；不建设公司镜像，不默认使用不受控第三方 GitHub 加速站。
- 海外官方源只在启动网络检测已确认直连或 proxy 可用后访问；不得在检测失败时静默继续。

### 5.3 代理与证书

- 同时识别大小写 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY`、`ALL_PROXY` 及对应小写变量；macOS 额外报告 system proxy，但 system proxy 不能代替实际 consumer 验证。
- 允许用户粘贴 Clash 生成的 `export KEY=value`、`KEY=value` 或以换行/分号分隔的环境变量片段。解析器只接受上述 proxy allowlist；禁止 `eval`、命令替换、重定向和任意 shell 执行。
- 校验 proxy URL 的协议、host、port 和可选认证信息；敏感信息只做脱敏展示。未知变量或非法语法应指出具体项并要求重新输入，不能部分执行。
- 解析成功后同时规范化大小写别名，注入本次 CLI 进程及其全部下载子进程；不写 shell rcfile、不修改 Clash 配置、不跨 CLI 会话持久化。
- Corepack 显式使用 `COREPACK_NPM_REGISTRY=zz`。`NODE_USE_ENV_PROXY=1` 只在 Node 22.21.0、24.x 及支持版本启用；Node 14/16/20 不能依赖该 Node 原生能力。
- proto 优先继承本次 CLI 的 proxy 环境；如受控版本必须使用 `[settings.http]` 才能覆盖全部请求，则由初始化器为本次执行生成临时配置，不持久覆盖用户配置。企业 TLS interception 应配置 CA。
- 禁止用 `curl -k`、`NODE_TLS_REJECT_UNAUTHORIZED=0`、`allow-invalid-certs=true` 作为自动恢复策略。

### 5.4 缓存与离线

- 静态服务器版本表无需联网读取。
- `latest Current` 先由初始化器从受控 Node index 解析为精确版本，再进入资产清单；不能把 `latest` 留到安装阶段临时解析。
- 首次初始化必须完成网络门禁；不得宣称离线可用。
- 安装完成后，五组精确 Node/pnpm、固定 global runtime 和 proto plugins 都在本地时，项目切换应可离线完成。

## 6. CLI 网络检测方案

CLI 提供两层自动检测和一个独立诊断入口：

1. 启动检测：CLI 入口立即检查国内基础源和海外官方链路；失败时引导用户开启 Clash/VPN、提供 proxy 环境变量并重试。通过后才进入环境诊断和方案选择。
2. 计划门禁：保守/激进主流程在任何环境写操作前，按实际资产和 consumer 强制执行完整检查与 prefetch/verify。
3. 独立诊断：用户可单独选择保守或激进计划运行，输出人类可读或 JSON 报告；具体命令名留到后续技术设计，不在原稿阶段锁死。

### 6.1 启动检测

- 使用小流量、有限超时的 GET/Range 请求检查 `zz`、npmmirror Node mirror、GitHub 官方发布链和 `nodejs.org`。启动检测只判断 CLI 是否具备继续收集方案信息的基本网络条件，不下载完整资产。
- 先使用当前进程环境检测。失败后检测已有 proxy 变量并报告 macOS system proxy；仍失败则进入 Clash/VPN 引导。
- 交互提示用户先开启 Clash/VPN，再选择“重新检测当前环境”“粘贴 proxy 环境变量”或“取消退出”。粘贴并校验成功后立即重试启动检测。
- 重试仍失败时保留在该交互中，展示按 DNS、connect、TLS、proxy、HTTP 分类的错误；用户可重新输入、重新检测或主动取消，不固定失败次数。
- 非交互模式必须由调用方预先提供有效 proxy 环境变量；启动检测失败即退出，不等待输入，不进入任何写操作。

### 6.2 按计划生成检查项

- 公共项：proxy/root CA、npmmirror Node index/checksum、`zz` metadata/tarball/redirect。
- 保守方案复用 nvm/fnm：追加实际 manager 的 Node 下载链，以及五个目标 Node 下 npm/Corepack consumer 的 registry 链。
- 保守方案新装 fnm：追加官方 installer、redirect 与最终 GitHub asset；不能用 fnm 官网可达推断 GitHub asset 可达。
- 激进方案：追加 proto binary、plugin locator、Node/pnpm WASM、Node versions API、Node archive/checksum、pnpm metadata/tarball，以及迁移 package 的传递依赖和平台可选包。
- 已有 Bun global provider：只追加 Bun package registry consumer；不检查、不下载 Bun installer。
- 已由静态 manifest 给出的五组 Node/pnpm 不需要远程 manifest；激进方案的最新 Current 仍需从受控 Node index 解析为精确版本后加入计划。

### 6.3 检测维度

- 不使用 ICMP ping 作为可达依据。
- 轻量 probe 至少记录 DNS、TCP/connect、TLS/CA、HTTP status、redirect 最终 host、响应耗时和实际代理路径。
- HEAD 不被支持或不能证明内容有效时，使用受限 GET/Range；installer 入口 200 不能替代最终 binary/plugin 检查。
- 分别验证实际 consumer：curl installer、Node/Corepack、npm/Bun registry、proto HTTP client。CLI 自身一次 fetch 成功不能推断其他 consumer 成功。
- 错误分类至少包含：DNS、connect timeout、TLS/CA、proxy、HTTP status、partial download、checksum mismatch、package integrity、传递依赖缺失。

### 6.4 输出与安全

- 每项输出：required/optional、consumer、source 类型、请求 URL、redirect 最终 host、direct/proxy、耗时、结果、错误分类和重试建议。
- 人类输出用于交互排障；JSON 用于 CI、客服和日志收集。
- proxy credentials、registry token、Authorization header、URL 敏感 query 必须脱敏。
- probe 成功不持久化 proxy；不得自动写 shell rcfile。
- `degraded` 只有在失败项全部是 optional/fallback 且主源、完整资产可用时成立；不得把必需项失败降级为 warning。

### 6.5 交互流程

```mermaid
flowchart TD
    START(["CLI 启动"]) --> STARTUP_PROBE["公共连通性检测<br/>zz、npmmirror、GitHub、nodejs.org"]
    STARTUP_PROBE --> STARTUP_OK{"启动检测通过?"}
    STARTUP_OK -- "否" --> VPN_PROMPT["提示开启 Clash / VPN<br/>重新检测、粘贴环境变量或取消"]
    VPN_PROMPT -- "粘贴" --> PARSE_PROXY{"安全解析并校验<br/>proxy allowlist"}
    PARSE_PROXY -- "失败" --> VPN_PROMPT
    PARSE_PROXY -- "成功" --> INJECT_PROXY["仅注入本次 CLI 与子进程"]
    INJECT_PROXY --> STARTUP_PROBE
    VPN_PROMPT -- "重新检测" --> STARTUP_PROBE
    VPN_PROMPT -- "取消" --> CANCEL(["退出，不修改环境"])
    STARTUP_OK -- "是" --> DIAGNOSE["环境诊断并由用户选择方案 / provider"]
    DIAGNOSE --> PLAN["生成实际下载计划<br/>区分 required / optional 与 consumer"]
    PLAN --> CACHE{"本次所需 cache 完整?"}
    CACHE -- "是，网络不可用" --> CACHED(["cached：允许继续"])
    CACHE -- "否" --> PROBE["轻量 probe<br/>DNS、TLS、HTTP、redirect、proxy"]
    PROBE --> REQUIRED_OK{"required probe 全通过?"}
    REQUIRED_OK -- "否" --> BLOCKED(["blocked：正常流程停止<br/>不修改旧环境"])
    REQUIRED_OK -- "是" --> PREFETCH["prefetch / staged install<br/>物化完整资产与依赖"]
    PREFETCH --> VERIFY{"SHA-256 / integrity 全通过?"}
    VERIFY -- "否" --> BLOCKED
    VERIFY -- "是，optional 也正常" --> READY(["ready：允许继续"])
    VERIFY -- "是，仅 optional 失败" --> DEGRADED(["degraded：报告后允许继续"])
```

## 7. 后续技术设计必须验证

- macOS x64/arm64、Linux glibc x64/arm64 所需 fnm/proto/Node/plugin 资产与 checksum。
- 国内直连、有效 Clash/VPN proxy、错误 proxy、非法粘贴内容、企业 CA、完全离线六类网络 fixture。
- installer 入口 200 但二级 asset 失败的场景。
- `zz` metadata 可达但 tarball redirect 失败的场景。
- Node 14/16/20 Corepack 在 `COREPACK_NPM_REGISTRY=zz` 下的真实下载行为。
- proto 受控版本的 plugin locator、`dist-url`、`registry-url`、proxy、offline cache 行为。
- 网络门禁失败后，shell、Corepack、nvm/fnm、default、PATH 均保持原状。

## 8. 已确认约束

`blocked` 不提供高级强制继续入口；cache 完整走 `cached`，特殊网络误判应修检测规则。普通 `--yes` 不能绕过启动检测或计划门禁。
