# Node 与 pnpm 工具链统一管理

> 状态：待评审。需求事实源为 `research/conservative-scheme.md`、`research/aggressive-scheme.md`、`research/network-access-review.md`；本文只收敛产品需求与验收，不承载实现细节。

## 1. 问题与目标

开发机与服务器的 Node/pnpm 版本不一致，会造成依赖解析、lockfile、构建和运行差异。现有 CLI 依赖 bun、fnm、Corepack、nrm 的固定安装链，不能按用户现状安全处理多版本、Corepack 差异和跨 Node 全局 CLI。

本任务提供两个由用户主动选择的级别：

- **保守方案**：保留现有 nvm/fnm，仅补齐服务器 Node/pnpm 精确组合、自动切换和 nrm。
- **激进方案**：迁移到 proto，统一管理 Node/pnpm，并解决全局 CLI 随 Node 切换重复安装或消失的问题。

两套方案共用启动网络检测、只读诊断、资产门禁、日志、安全确认和结果报告。

## 2. 支持范围

- 平台：macOS、Linux；架构为 CLI 和上游工具共同支持的 x64/arm64。
- Shell：zsh、bash、Fish。
- CLI 自身运行时：Node.js 22+；构建产物继续为 ESM 单 bundle。
- Windows native、服务器环境修改、任意第三方 GitHub 加速站、国内无代理可用性不在本轮范围。
- 不把 Node 14/16 描述为推荐或安全版本；它们只用于匹配服务器 legacy 环境。

## 3. 静态服务器基线

| Node | pnpm |
|---|---|
| 14.21.3 | 7.4.1 |
| 16.19.0 | 7.4.1 |
| 20.11.0 | 9.7.0 |
| 22.21.0 | 10.12.4 |
| 24.15.0 | 10.12.4 |

该表作为静态 manifest 打入 CLI，随代码审查和 CLI 发版更新；运行时不从远端拉取或静默覆盖。

## 4. 通用需求

### R1. CLI 启动网络检测

网络检测发生在环境诊断和方案选择之前。

- 启动时以小流量、有限超时检查 `zz`、npmmirror Node mirror、GitHub 官方发布链和 `nodejs.org`。
- 失败时暂停后续流程，提示用户开启 Clash/VPN，并提供“重新检测当前环境”“粘贴 proxy 环境变量”“取消退出”。
- 支持大小写 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY`，以及 `export KEY=value`、`KEY=value`、换行或分号分隔格式。
- 只能解析 proxy allowlist；禁止 `eval`、命令替换、重定向和任意 shell 执行。非法输入必须整体拒绝，不得部分应用。
- proxy URL 必须校验协议、host、port 和可选认证；日志必须脱敏。
- 代理仅注入本次 CLI 与子进程，不写 shell rcfile、不修改 Clash 配置、不跨会话持久化。
- 失败后允许反复重新检测或重新输入，直到成功或用户取消；非交互模式失败直接退出。
- `--yes` 不得绕过启动检测。取消或失败时不得修改环境。

### R2. 只读环境诊断

启动网络检测通过后，CLI 必须展示：

- OS、架构、当前 shell、相关 rcfile、PATH 顺序和同名命令抢占。
- nvm、fnm、proto、Node、npm、pnpm、Corepack、Bun、nrm 的存在性、版本、真实路径和来源。
- `NVM_DIR`、`FNM_DIR`、`PROTO_HOME`、`PNPM_HOME`、npm global prefix。
- `.nvmrc`、`.node-version`、`packageManager`、`engines`、`devEngines` 及已有自动切换 hook/shim。
- Node mirror、package registry、proxy、企业 CA、nrm sources。
- 两套方案会产生的冲突、写操作、破坏性操作和需要用户选择的 provider。

通用诊断只检查基线表中的五个 Node 是否存在，不枚举表外 Node。用户选择激进方案后，才为迁移目的扫描 nvm/fnm 管理的全部 Node 和全局包。

诊断阶段不得写 rcfile、切换 default、启停 Corepack、安装/卸载工具或删除目录。

### R3. 方案选择与非交互约束

- 交互模式必须让用户明确选择“保守方案”“激进方案”“取消”。没有默认方案。
- 检测到 proto 不能自动进入激进方案；`--yes` 不能代替方案选择。
- 非交互模式必须显式提供方案及该方案所需的 manager/provider/清理授权；参数缺失时退出，不猜默认值。
- 用户取消 prompt 视为正常取消，退出码为 0；实际失败使用非零退出码。

### R4. 下载源与完整资产门禁

- 初始化器自身安装 package 时显式使用 `zz`：`https://rcnpm.zhuanspirit.com/`。
- Node archive/checksum 使用 `https://npmmirror.com/mirrors/node/`。
- Corepack 使用 `COREPACK_NPM_REGISTRY=zz`；proto pnpm plugin 使用 `registry-url=zz`。
- fnm、proto 和 proto plugins 通过已验证的 Clash/VPN proxy 访问官方发布源；不建设公司 binary/plugin 镜像，不使用第三方 GitHub 加速站。
- 用户选定方案/provider 后，按真实执行计划生成资产清单；分别验证 curl、npm/Corepack、Bun 和 proto 等实际 consumer。
- 轻量 probe 之后必须完成 prefetch/verify：binary/archive 校验 SHA-256；registry package 物化完整传递依赖和平台可选包并校验 integrity。
- 结果为 `ready`、`cached`、`degraded`、`blocked`。任一 required 资产失败即 `blocked`，且不得开始环境写操作。
- `blocked` 不提供强制继续入口；普通 `--yes` 不能绕过。完整 cache 可进入 `cached`。
- 禁止自动使用 `curl -k`、`NODE_TLS_REJECT_UNAUTHORIZED=0`、`allow-invalid-certs=true`。

### R5. default 与项目声明

- 有项目版本声明时按声明选择；无声明时使用当前管理器 default，不做额外硬切换。
- 保守方案复用已有有效 nvm/fnm default；仅新装管理器或 default 缺失/失效时设为 24.15.0。
- 激进方案复用已有有效 proto default；首次安装/迁移时把本次解析的最新 Node Current 精确版本设为 initial default。
- 用户后续修改 default 后，重跑 CLI 不得重置。

### R6. nrm 与 registry

- 两套方案都必须保证 nrm 可用，并补齐 `zz`、`taobao` 两个 source。
- 首次安装 nrm 时 current registry 为 `zz`；已有 nrm 不改变 current registry。
- 用户后续通过 nrm 切换 registry 后，CLI 重跑不纠正、不切回；只补齐缺失 source。

## 5. 保守方案需求

### R7. Node 管理器

- 已有单一 nvm 或 fnm：复用。
- nvm、fnm 都没有：安装 fnm。
- nvm 与 fnm 同时存在：展示冲突，由用户选择本次 manager；取消则不修改。
- 已有 proto：不叠加 nvm/fnm，询问是否转激进方案；拒绝则取消。
- 不卸载现有 manager、不迁移全局包、不处理基线外 Node。

### R8. 自动切换

- 检测 zsh/bash/Fish 中已有 `.nvmrc`/`.node-version` 自动切换机制；有效时复用。
- 缺失时写入带稳定 marker、可幂等更新和回滚的 hook。
- 必须在全新 shell 中验证自动切换，而非只检查 rcfile 文本。

### R9. Node/pnpm 组合

- 仅检测、安装、验证五组基线；表外 Node 不枚举、不修改。
- 每个目标 Node 在独立 manager 上下文中检测 npm、pnpm、Corepack binary/shim 和 PATH 来源。
- Corepack 状态分为：未安装、已安装未接管 pnpm、已启用且实际接管 pnpm。
- 目标 Node 已由 Corepack 接管 pnpm：使用该 Corepack 实际支持的命令预装映射版本。
- 未由 Corepack 接管：使用该 Node 自身 npm 执行 `npm install -g pnpm@<version>`。
- 五个 Node 允许混合 provider。安装后逐组验证版本、binary 路径和来源。
- Corepack 网络失败时应用 `zz` 和本次 proxy/env-proxy 后重试；仍失败则报告，不停用 Corepack、不回退 npm global。

### R10. 保守方案 nrm provider

- 先判断已有 nrm 是否在五个目标 Node 场景均可发现、可执行且配置正确；满足则复用。
- 已有有效 Bun 时，询问安装到“Bun global”或“每个目标 Node”；没有 Bun 时不安装 Bun，直接装到每个目标 Node。
- Bun provider 必须让 nrm 使用 Bun/固定兼容 runtime，不能因当前项目切到 Node 14/16 而使用其 `#!/usr/bin/env node`。
- Node provider 必须为每个目标 Node 选择已验证兼容版本，不能统一使用 registry `latest`。

## 6. 激进方案需求

### R11. 旧环境盘点先于 proto 安装

- 扫描 nvm/fnm 管理的全部 Node、global prefix、全局 package 精确版本、bin、来源和 default。
- 排除 `npm`、`corepack`、`pnpm`；它们由新工具链负责。
- 同名 package 选择本机已安装 SemVer 最高版本，不读取 registry `latest`。
- git/file/workspace/global link、非法版本、native addon、engine 不兼容和 bin 冲突进入异常清单，不猜测迁移。
- 记录 Bun global 状态。只有 Bun 可运行、已有 global package 且 global bin 生效，才算已有 Bun global 方案。
- 任何安装前向用户展示迁移来源、去重、排除、异常、目标目录、runtime 和 PATH 影响。

### R12. 网络门禁、备份和旧链路停用顺序

1. 只读盘点并生成迁移 manifest。
2. 用户选择迁移 provider。
3. 完成全部资产 prefetch/verify。
4. 备份 rcfile、配置、脚本和迁移 manifest。
5. 逐个旧 Node 关闭 Corepack 对 pnpm/pnpx 的接管。
6. 停用 nvm/fnm 初始化、自动切换 hook 和 active PATH；保留旧目录。
7. 安装并验证 proto。
8. 全部验收通过后，独立确认是否删除旧目录。

网络失败发生在第 3 步，不触发任何旧环境修改。

### R13. nvm/fnm 引用处理

- 限定扫描 zsh/bash/Fish rcfile、用户可写 PATH 目录、`~/.local/bin`、`~/bin`、`~/.config` 和用户追加目录。
- nvm/fnm 初始化及语义明确的 `use`/`exec` 可替换为 proto 等价配置。
- 指向旧 Node binary 的绝对路径只报告文件、行号、目标路径和建议；不改、不删、不阻塞。
- 复杂或无法证明等价的引用同样只报告，不猜测改写。

### R14. proto 工具链

- 安装经过兼容验证的精确 proto 版本，默认关闭 telemetry。
- 配置 `~/.proto/shims` 在 `~/.proto/bin` 前，并验证 zsh/bash/Fish 新 shell。
- 先显式安装工具和生成 shim，再开启 auto-install。
- 开启 npm、pnpm 的 `shared-globals-dir`。
- 安装五个基线 Node、三个 pnpm 精确版本，以及安装时最新的 Node Current。
- `latest Current` 必须在旧链路停用前解析为精确版本、进入资产门禁并记录；不在安装中途重新解析。
- pnpm 必须命中 proto shim，不再由 Corepack 接管。
- proto 必须兼容 `.nvmrc`、`.node-version`、`packageManager`、`engines`、`devEngines` 等开放声明，并逐组验证 Node/pnpm 关系。

### R15. 全局 CLI 迁移

- 已有有效 Bun global 方案时，用户可选“继续 Bun global”或“proto shared globals”；无有效 Bun 方案时只提供 proto 或取消。
- 无论选择哪种 provider，proto 的 `shared-globals-dir` 都开启。
- proto provider 使用固定 Current 精确版本对应的 npm 重新安装标准 registry package；不复制旧目录。
- Bun provider 补齐缺失 package，并把低版本升级到本机已安装过的 SemVer 最高版本；不读取 registry `latest`。
- Node 脚本型 bin 使用受管 wrapper 固定到独立 Current runtime；原生 binary/shell script 不包装。
- 切换五个项目 Node 后，全局 CLI 必须仍可发现并由固定 runtime 执行。
- 固定 runtime 升级必须由用户单独确认，并重新安装/验证全部 CLI，尤其 native addon。

### R16. 清理、回滚与完成状态

- proto 主流程失败：恢复 rcfile、脚本和旧 hook；旧 nvm/fnm 目录必须保留。
- 主流程成功后展示待删目录、残留 shim、空间和不可回滚影响，取得独立确认后才删除。
- 用户拒绝删除时工具链可用，但结果标记“部分完成：旧环境未清理”。
- `--yes` 不得授权删除旧目录；非交互模式需独立破坏性授权参数。
- 重跑必须保留用户 default、provider 选择和未处理异常，不重复迁移或重写满足项。

## 7. 可观测性

完成报告必须包含：

- 方案、manager/provider、shell、PATH 权威来源。
- 每组 Node/pnpm 的目标/实际版本、binary 路径、Corepack/npm/proto provider。
- default、固定 global runtime、自动切换验证。
- 实际 Node mirror、package registry、proxy 是否使用（脱敏）、nrm sources/current 是否被保留。
- 安装、复用、跳过、失败、异常、未处理绝对路径和恢复命令。
- 激进方案的迁移 manifest、备份位置、旧目录清理状态。

网络诊断作为根命令启动阶段的一部分输出人类可读报告，不提供独立命令入口；内部结构化数据仍必须稳定并脱敏，供执行报告和测试使用。

## 8. 验收标准

### AC-COMMON

- [ ] AC-C01：CLI 启动先检测网络；失败时可安全接收 Clash proxy 环境变量并重试，取消不写环境。
- [ ] AC-C02：恶意/非法 proxy 片段不会执行；proxy 不持久化且敏感信息不出现在日志/JSON。
- [ ] AC-C03：诊断只读，准确报告 manager、基线 Node、Corepack 三态、PATH、shell 和项目声明。
- [ ] AC-C04：交互无默认方案；非交互参数不全时不执行；`--yes` 不代替方案/provider/删除授权。
- [ ] AC-C05：完整资产门禁失败时所有 shell、Corepack、manager、default、PATH 保持原状。
- [ ] AC-C06：首次 nrm 默认 `zz`；已有/后续 current registry 不被重跑改变。

### AC-CONSERVATIVE

- [ ] AC-S01：无 manager 安装 fnm；单一 nvm/fnm 复用；冲突由用户选择；proto 转激进确认。
- [ ] AC-S02：只处理五个基线 Node，表外 Node 和已有 default 不受影响。
- [ ] AC-S03：五组 Node/pnpm 版本与路径全部匹配，且允许 Corepack/npm global 混合 provider。
- [ ] AC-S04：Corepack 失败不被静默改为 npm global，原 shim 状态保持。
- [ ] AC-S05：zsh/bash/Fish 自动切换生效；无声明时沿用 default。
- [ ] AC-S06：nrm 在五个 Node 下可执行；Bun provider 不被 Node 14/16 shebang 污染。
- [ ] AC-S07：重复运行不重复 hook/source/安装，不删除 manager、Node 或全局包。

### AC-AGGRESSIVE

- [ ] AC-A01：迁移 manifest 完整、最高 SemVer 去重正确、异常不被自动迁移。
- [ ] AC-A02：provider 预览和选择发生在任何全局 package 安装前。
- [ ] AC-A03：旧链路停用前全部资产已校验；proto 失败可恢复原 shell/Corepack 环境。
- [ ] AC-A04：proto 安装五组基线和 Current；default、auto-install、telemetry、shim 顺序符合需求。
- [ ] AC-A05：pnpm 由 proto 接管；项目声明能选择并验证目标 Node/pnpm。
- [ ] AC-A06：全局 CLI 只安装一份，切换五个 Node 后仍由固定 Current runtime 执行。
- [ ] AC-A07：旧 Node 绝对路径只报告不阻塞；复杂引用不被猜测修改。
- [ ] AC-A08：旧目录只在主流程成功和独立确认后删除；拒绝删除准确标记部分完成。
- [ ] AC-A09：重复运行不重置 default、不升级固定 runtime、不重新选择 provider。

### AC-QUALITY

- [ ] AC-Q01：单元测试覆盖纯解析、状态归约、plan 生成、幂等和安全边界，不调用真实网络/用户环境。
- [ ] AC-Q02：Docker/隔离 E2E 覆盖 fresh、nvm、fnm、proto、冲突、失败回滚、重复执行和三种 shell 专项。
- [ ] AC-Q03：网络 fixture 覆盖直连、有效 proxy、错误 proxy、恶意输入、partial download、checksum/integrity、离线 cache。
- [ ] AC-Q04：`pnpm typecheck`、`pnpm lint:fix`、`pnpm test:run`、`pnpm build` 通过。

## 9. 非目标

- 不安装 Bun 作为两套方案的前置；Bun 只在已存在时成为 provider 选项。
- 不管理用户日常 registry 切换。
- 不保证任意第三方全局 CLI、native addon 都能迁移成功；失败必须可见、可恢复。
- 不自动修改旧 Node 绝对路径脚本，不扫描系统级不可写目录。
- 不在本任务内建设公司 binary/plugin 镜像或长期离线安装包仓库。

## 10. 已确认 CLI 入口

- 最终只交付根命令 `nlab-node-env-init`，无 subcommand。
- `setup`、`network`、`bun`、`fnm`、`corepack`、`nrm`、`all` 均视为前期测试入口，新版本全部删除。
- 不保留兼容层、alias 或迁移提示入口，也不继续执行任何测试入口副作用。
- 交互执行直接运行根命令；非交互执行也只使用根命令 flags，例如 `--mode`、manager/provider 和清理授权。
- 该变更按 breaking change 处理，help、测试、构建产物和用户文档不得展示任何 subcommand。
- 当前无阻塞开放问题；进入实现仍需用户整体批准四份规划文档。
