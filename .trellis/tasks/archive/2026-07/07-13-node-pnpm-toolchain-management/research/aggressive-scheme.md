# 激进方案原稿

> 状态：讨论稿。本文是激进方案基础事实源；讨论期间先维护本文，PRD/design 后续从三份基础原稿统一收敛。

## 1. 目标

使用 proto 统一管理 Node 与 pnpm；开启共享全局包目录；迁移 nvm/fnm 下的全局 CLI；清理旧管理器、Corepack shim 和 shell 冲突。

当前落地范围沿用仓库现状：macOS/Linux 下的 zsh、bash、Fish；Windows native 不在本轮方案内。

服务器版本仍使用五组精确基线。除此之外，额外安装最新 Current：首次迁移时同时作为 proto 初始 default 和全局 CLI runtime。有项目声明时按声明切换；无声明时使用 proto default。

| Node | pnpm |
|---|---|
| 14.21.3 | 7.4.1 |
| 16.19.0 | 7.4.1 |
| 20.11.0 | 9.7.0 |
| 22.21.0 | 10.12.4 |
| 24.15.0 | 10.12.4 |

五组关系作为静态 manifest 内置在 CLI bundle 中，随 CLI 发版审计和更新；运行时不拉取远程 manifest。Node 14/16 仅用于匹配服务器 legacy 环境，不作为推荐版本或默认候选。

## 2. 顺序结论

激进方案没有默认入口。CLI 完成只读诊断后，只有用户明确选择激进方案才进入本文流程；不能根据 proto 是否存在、`--yes` 或其他环境状态自动进入。

CLI 入口公共网络检测必须先通过：失败时提示用户开启 Clash/VPN，并允许安全粘贴 proxy 环境变量；变量只作用于本次 CLI 与子进程。本文流程继承该网络会话，具体规则以《网络处理方案原稿》为准。

“旧环境处理早于 proto 安装”拆成两层：

1. proto 安装前：完成只读盘点、迁移清单、备份、Corepack pnpm 停用、旧 hook 与冲突脚本退出 active PATH。
2. proto 验证后：再物理删除 nvm/fnm 数据。

不能先删 nvm/fnm 目录。全局包清单、包版本和回滚源都依赖旧目录；提前删除会让迁移不可恢复。

网络处理位于旧链路停用之前：先计算完整资产清单、预下载并校验 proto、plugins、Node、pnpm 和迁移包。它不属于 proto 安装，也不改变 active PATH；符合“旧环境处理早于安装”，同时避免断网后旧环境已停用。

## 3. 迁移阶段

### 阶段 A：只读盘点与迁移清单

- 记录操作系统、CPU 架构、当前 shell，以及 zsh/bash/Fish 相关 rcfile。
- 探测 shell、PATH、nvm、fnm、proto、Bun、Corepack、Node、npm、pnpm、nrm 的版本、实际路径、来源和命令优先级；报告同名 shim/bin 冲突。
- 记录 `NVM_DIR`、`FNM_DIR`、`PROTO_HOME`、`PNPM_HOME`、npm global prefix、Node mirror、package registry、proxy、企业 CA 和 nrm sources。
- 读取当前目录可见的 `.nvmrc`、`.node-version`、`packageManager`、`engines`、`devEngines`，用于验证 proto 能否兼容已有开放声明。
- 已有 proto 时检查版本、plugin、shim、default、shared globals、auto-install 和 PATH；兼容状态复用，不兼容状态只展示修复/升级影响并等待确认，不静默覆盖。具体兼容阈值待技术调研。
- 激进方案为迁移全局包，需要扫描 nvm/fnm 管理的全部 Node；此处不受“只检测五个服务器 Node”的保守方案约束。
- 对每个旧 Node 记录：Node 版本、global prefix、全局包名与精确版本、binary、安装来源。
- 全局包迁移排除：
  - `npm`：Node 随附工具。
  - `corepack`：激进方案明确停用。
  - `pnpm`：改由 proto 按项目版本管理，不作为普通全局包迁移。
- 记录 Bun global 包、Bun global bin 和 PATH。只有“Bun 可运行、已有 global 包且 global bin 生效”才算已有 Bun global 方案。
- 生成迁移 manifest 和冲突表。同名包在 nvm、fnm、Bun 中存在多个版本时，按 SemVer 选择“本机已安装版本中的最高版本”；不读取 registry `latest`，避免迁移隐式升级。
- 非 registry 安装、global link、版本字段非法或无法按 SemVer 比较的包进入异常清单，不参与自动去重和安装。
- 盘点阶段只读，不写 rcfile、不关闭 Corepack、不改变 default、不删除旧目录。

### 阶段 B：备份并停用旧链路

- 备份将修改的 rcfile、用户级脚本、nrm 配置、registry 配置和迁移 manifest。
- 在每个相关旧 Node 环境中关闭 Corepack 对 `pnpm` / `pnpx` shim 的管理；不要求卸载 Node 随附的 Corepack package。
- 从 shell active 配置中移除或停用 nvm/fnm 初始化、自动切换 hook 和旧 PATH 注入。
- 保留 nvm/fnm 安装目录、Node 版本和包文件，直到 proto 全部验证通过。

### 阶段 B 前置：网络门禁与资产缓存

- 检查 proto installer 的最终 GitHub binary、Node/pnpm WASM plugins、Node 版本列表、Node archive/checksum、pnpm metadata/tarball，以及迁移清单全部 registry packages、传递依赖和平台可选包。
- binary/archive 下载到临时 cache 并通过 SHA-256 校验；registry package 通过 staged install 物化完整 package-manager cache 并校验 integrity。全部成功后才允许进入阶段 B。
- Node archive/checksum 使用 npmmirror；pnpm 与迁移包使用 `zz`。
- proto binary、WASM plugins 与 `nodejs.org` 版本 API 通过 CLI 启动阶段验证过的 Clash/VPN proxy 访问官方源；不建设公司镜像，不默认使用第三方 GitHub 加速站。
- 仅设置 `dist-url` 不能覆盖 Node plugin 固定请求的 `nodejs.org` 版本 API，因此该 API 必须包含在 proxy 实际 consumer 检查中。
- 网络门禁失败时停止；不关闭 Corepack、不停用 nvm/fnm hook、不修改 PATH。

### 阶段 C：搜索和处理 nvm/fnm 引用

搜索范围必须可控：

- zsh、bash、Fish 的已知 rcfile。
- 用户可写 PATH 目录及 `~/.local/bin`、`~/bin`、`~/.config` 中的脚本配置。
- 用户级启动配置；系统目录只报告，不自动修改。
- 排除缓存、`node_modules`、`.git`、nvm/fnm 自身数据目录；允许用户追加扫描目录。

搜索关键字至少包含 `nvm`、`fnm`、`NVM_DIR`、`FNM_DIR` 和指向旧 Node binary 的绝对路径。结果分四类：

1. nvm/fnm 初始化与自动切换：替换为 proto setup/activation。
2. 语义明确的 `nvm use`、`fnm use`、`nvm exec`、`fnm exec` 包装：改写为 proto 等价调用。
3. 任何指向旧 Node binary 绝对路径的脚本或配置：记录文件、行号、目标 Node 路径和处理建议，由用户自行处理；不自动改写、不删除、不阻塞迁移。
4. 其他复杂脚本或无法证明等价的引用：只报告，禁止猜测改写或删除，同样不阻塞迁移。

上述未处理异常必须进入最终摘要。它们可以导致对应自定义命令失效，但不影响 proto、版本矩阵和已迁移全局 CLI 的主流程验收。

### 阶段 D：安装并配置 proto

- 安装受控版本的 proto，默认关闭 telemetry。
- 受控 proto 版本必须满足当前 Node/pnpm plugin 的最低版本，并支持 `url-rewrites`、HTTP proxy 与 root CA。
- 配置 proto shim/activation，确保 `~/.proto/shims` 与 `~/.proto/bin` 的 PATH 优先级正确。
- 首次显式安装完成后再开启 `auto-install`；不能假设空机器已有 shim。
- 开启共享全局目录：

```toml
[tools.npm]
shared-globals-dir = true

[tools.pnpm]
shared-globals-dir = true
```

- 预装服务器基线中的五个 Node 与三个 pnpm 精确版本。
- 额外解析 `latest` 别名并安装最新 Current。首次安装或首次迁移到 proto 时，将解析出的精确版本设为 proto 初始 default，并同时记录为独立全局 CLI runtime；已有有效 proto default 时保持用户设置。
- `latest Current` 由初始化器先从受控 Node index 解析为精确版本并纳入网络门禁；不得在旧环境停用后临时解析。
- 用户后续修改 proto default 后不得被 CLI 重置；全局 CLI wrapper 继续固定使用原先记录的 Current 精确版本，不跟随 default 改动。
- 独立 runtime 只能经用户确认后升级；升级后必须重装或验证全部全局 CLI，尤其是 native addon。
- 项目声明分别驱动 Node 和 pnpm；proto 必须兼容 `.nvmrc`、`.node-version`、`packageManager`、`engines`、`devEngines` 中可表达的现有声明，不能强迫项目改用 proto 私有格式。
- `pnpm` 必须命中 proto shim，不再由 Corepack 接管。五组 Node/pnpm 关系需逐项验证；若项目声明不能单独表达关系，CLI 必须做关系校验，不能把“分别安装成功”当作关系已建立。

### 阶段 E：确认迁移方式并迁移全局 CLI

任何全局包安装前，必须向用户展示迁移预览：

- 从哪些 nvm/fnm Node 版本发现了哪些全局包及其精确版本。
- 排除的 `npm`、`corepack`、`pnpm`，以及排除原因。
- 按“本机已安装 SemVer 最高版本”去重后的待迁移包、版本选择依据、预计跳过项。
- 当前 Bun global 包和 PATH 状态。
- 每种可选 provider 的目标目录、安装 runtime、PATH 优先级和影响。
- 尚未处理的旧 Node 绝对路径异常；明确这些异常不会阻塞迁移。

展示后询问迁移方式：

- 已有有效 Bun global 方案时：提供“继续使用 Bun global（推荐）”“迁移到 proto shared globals”“取消激进方案”。
- 没有有效 Bun global 方案时：提供“迁移到 proto shared globals（推荐）”“取消激进方案”；不为了迁移全局 CLI 新建 Bun global 方案。
- 选择 proto shared globals 时，使用独立全局 CLI runtime 对应的 npm 安装迁移清单。
- 选择 Bun global 时，迁移缺失包到 Bun；若 Bun 现有版本低于去重结果，则升级到本机已安装过的最高版本。proto 的 `shared-globals-dir` 仍开启，但不与 Bun 重复安装同一 CLI。
- 非交互模式必须显式指定 provider；缺少参数时停止，不静默选择。

共同规则：

- 通过 package manager 重新安装，不直接复制旧 package 目录，避免 native addon、shebang 和绝对路径残留。
- 只自动迁移可从目标 registry 重新解析的标准包；git/file/workspace 安装和 global link 只报告来源与处理建议，不猜测替代包。
- 安装前检测不同 package 提供相同 bin 名的冲突；冲突项不得依赖安装顺序决定最终命令。
- 对每个迁移 package 检查 `engines.node`、native addon 和 postinstall；不兼容或需要重新编译的项进入报告，不能因 binary 可发现就判定可执行。
- nrm 必须迁移或补装，并确保 `zz`、`taobao` 存在；首次安装 nrm 时默认 `zz`，已有或用户后续切换的 current registry 不再干预。
- 每个包记录成功、跳过、冲突、失败；失败不得静默丢包。
- Bun 与 proto shared globals 同时存在时，PATH 必须只有一个权威 CLI 提供者；proto 继续负责 Node/pnpm shim。
- 对 `#!/usr/bin/env node` 等 Node 脚本型 global bin 生成受管 wrapper，显式使用独立全局 CLI runtime；原生 binary 和 shell script 不包装。

### 阶段 F：验证与最终清理

- 在全新 zsh、bash、Fish shell 中验证 PATH、自动切换和无 nvm/fnm/Corepack 抢占。
- 逐项验证五组 Node/pnpm fixture。
- 切换五个 Node 后验证迁移 CLI 可发现，并用固定 runtime 验证实际可执行。
- 验证 nrm 的 `zz`、`taobao` 源、本次安装使用的 `zz` registry、Bun/proto global provider 和所有脚本替换结果；不要求用户 current registry 固定为 `zz`。
- 失败：恢复 rcfile、脚本和旧 hook，重新启用原环境；旧目录始终保留。
- 成功：展示待删除的 nvm/fnm 目录、残留 shim、占用空间和不可回滚影响，取得独立破坏性确认后删除；不保留 dormant 旧环境。
- 用户拒绝最终删除时，proto 工具链保持可用，但激进方案标记为“部分完成：旧环境未清理”。非交互模式必须显式提供清理授权，不能仅凭普通 `--yes` 扩大删除范围。
- 完成摘要必须包含实际 proto/plugin 版本、五组 Node/pnpm 与 binary 路径、default、固定 global runtime、provider、迁移包结果、Node mirror、package registry、nrm sources、未处理引用和回滚/恢复项。
- 重跑必须幂等：已满足的版本、plugin、shared globals、wrapper、source、shell marker 和用户 default 不重复写、不被重置。

## 4. 交互流程

```mermaid
flowchart TD
    START(["启动激进方案<br/>已通过 CLI 公共网络检测"]) --> PREFLIGHT["只读诊断<br/>Shell、PATH、管理器、Bun、Corepack"]
    PREFLIGHT --> INVENTORY["扫描全部 nvm/fnm Node<br/>记录全局包、版本、binary、来源"]
    INVENTORY --> EXCLUDE["排除 npm、corepack、pnpm<br/>生成迁移 manifest"]
    EXCLUDE --> BUN_STATE{"已有有效 Bun global 方案?"}
    BUN_STATE -- "是" --> PREVIEW_BOTH["展示迁移预览、包清单、冲突<br/>Bun 与 proto 两种 provider 影响"]
    BUN_STATE -- "否" --> PREVIEW_PROTO["展示迁移预览、包清单、冲突<br/>proto provider 目标目录和影响"]
    PREVIEW_BOTH --> PICK_PROVIDER{"用户选择迁移方式"}
    PREVIEW_PROTO --> PICK_PROVIDER
    PICK_PROVIDER -- "Bun global" --> TARGET_BUN["目标 provider：Bun global"]
    PICK_PROVIDER -- "proto shared globals" --> TARGET_PROTO["目标 provider：proto shared globals<br/>使用独立 global runtime 安装"]
    PICK_PROVIDER -- "取消" --> CANCEL(["取消激进方案，不修改环境"])

    TARGET_BUN --> DEDUPE
    TARGET_PROTO --> DEDUPE
    DEDUPE["同名包按本机已安装的<br/>SemVer 最高版本去重"] --> SPECIAL_SOURCE["git/file/link/非法版本进入异常清单<br/>不阻塞标准包迁移"]
    SPECIAL_SOURCE --> NETWORK_GATE{"proto、plugins、版本 API、Node/pnpm<br/>及迁移包完整下载链可达?"}
    NETWORK_GATE -- "否" --> NETWORK_STOP(["停止：输出失败端点与重试命令<br/>不修改旧环境"])
    NETWORK_GATE -- "是" --> PREFETCH["预下载全部资产并校验<br/>写入临时 cache"]
    PREFETCH --> BACKUP["备份 rcfile、脚本、配置、manifest"]

    BACKUP --> DISABLE_COREPACK["逐个旧 Node 关闭<br/>Corepack pnpm / pnpx shim"]
    DISABLE_COREPACK --> DETACH_OLD["停用 nvm/fnm 初始化、hook、PATH 注入<br/>保留旧目录与 Node 数据"]
    DETACH_OLD --> SEARCH_REFS["限定范围搜索 nvm/fnm 指令<br/>及旧 Node 绝对路径"]
    SEARCH_REFS --> CLASSIFY{"引用类型"}
    CLASSIFY -- "初始化或 use/exec" --> STAGE_REWRITE["暂存 proto 等价替换"]
    CLASSIFY -- "旧 Node 绝对路径" --> PATH_WARNING["记录文件、行号、目标路径<br/>用户自行处理，不阻塞"]
    CLASSIFY -- "复杂或含糊" --> MANUAL["记录异常和建议<br/>不阻塞迁移"]
    STAGE_REWRITE --> INSTALL_PROTO
    PATH_WARNING --> INSTALL_PROTO
    MANUAL --> INSTALL_PROTO

    INSTALL_PROTO["安装受控版本 proto<br/>配置 shims、telemetry=false"] --> SHARED_GLOBALS["开启 npm/pnpm shared-globals-dir"]
    SHARED_GLOBALS --> INSTALL_MATRIX["预装五个 Node、三个 pnpm<br/>首次 bootstrap 后开启 auto-install"]
    INSTALL_MATRIX --> INSTALL_RUNTIME["解析 latest Current 并记录精确版本<br/>同时作为固定 global runtime"]
    INSTALL_RUNTIME --> DEFAULT_STATE{"已有有效 proto default?"}
    DEFAULT_STATE -- "是" --> KEEP_DEFAULT["保留用户 default"]
    DEFAULT_STATE -- "否" --> SET_DEFAULT["将 Current 精确版本设为初始 default"]
    KEEP_DEFAULT --> VERIFY_PNPM
    SET_DEFAULT --> VERIFY_PNPM
    VERIFY_PNPM["确认 pnpm 命中 proto shim<br/>Corepack 不再接管"]

    VERIFY_PNPM --> SELECTED_PROVIDER{"已确认的迁移 provider"}
    SELECTED_PROVIDER -- "Bun global" --> REINSTALL_BUN["用 Bun 重装缺失全局 CLI"]
    SELECTED_PROVIDER -- "proto shared globals" --> REINSTALL_NODE["用独立 global runtime 对应 npm<br/>install -g 重装全局 CLI"]
    REINSTALL_BUN --> NRM["迁移/安装 nrm，补齐 zz、taobao<br/>首次安装默认 zz，后续不干预切换"]
    REINSTALL_NODE --> NRM
    NRM --> WRAP_NODE_CLI["为 Node 脚本型 global bin 生成<br/>固定 global runtime wrapper"]
    WRAP_NODE_CLI --> APPLY_REWRITE["应用 proto shell 配置和脚本替换"]
    APPLY_REWRITE --> VERIFY["新 Shell 验证<br/>五组版本、自动切换、全局 CLI、PATH"]
    VERIFY --> REPORT_WARNINGS["输出未处理旧 Node 绝对路径异常<br/>不计为主流程失败"]
    REPORT_WARNINGS --> SUCCESS{"主流程全部通过?"}
    SUCCESS -- "否" --> ROLLBACK["恢复 rcfile、脚本、旧 hook<br/>保留旧环境并输出失败项"]
    SUCCESS -- "是" --> CLEAN_PREVIEW["展示 nvm/fnm 待删除路径、空间<br/>以及不可回滚影响"]
    CLEAN_PREVIEW --> CLEAN_CONFIRM{"确认删除旧环境?"}
    CLEAN_CONFIRM -- "否" --> CLEAN_PARTIAL["工具链可用，旧环境未清理<br/>标记部分完成"]
    CLEAN_CONFIRM -- "是" --> CLEAN["删除旧目录、残留 shim<br/>再次验证"]
    CLEAN --> DONE(["完成"])
    CLEAN_PARTIAL --> DONE
```

## 5. 待确认

已确认不建设 proto binary/plugin 公司镜像，也不承诺国内无代理首次 bootstrap；官方 GitHub 与 `nodejs.org` 请求统一继承本次 CLI 已验证的 Clash/VPN proxy。

已有 proto 的“兼容可复用”版本/plugin 阈值仍需技术调研；调研结果只决定复用或提示升级，不能授权静默覆盖用户配置。

## 6. 已知落地约束

- `shared-globals-dir` 只统一安装目录，不固定脚本 runtime。普通 `#!/usr/bin/env node` 会继续使用当前项目 Node，因此 Node 脚本型 CLI 必须通过受管 wrapper 调用独立 global runtime。
- Bun global 同样只共享安装位置。当前机器的 Bun global `nrm` 是指向 package script 的 symlink，shebang 仍为 `#!/usr/bin/env node`，不会自动改用 Bun runtime。
- wrapper 必须使用已记录的精确 runtime 版本，不能在每次执行时解析 `latest`；原生 binary、shell script 保持原执行方式。
- 多个 package 提供相同 bin 名时必须进入冲突报告，不能靠最后安装者覆盖。
- Corepack shim 停用前必须记录各旧 Node 的启用状态和 pnpm 版本，供回滚时恢复。
- shell 切换必须采用“备份、暂存、安装 proto、原子启用”的事务顺序，避免新 shell 在中间状态同时失去旧管理器和 proto。
- proto 官方 installer、builtin Node/pnpm plugin 均落到 GitHub Release；`url-rewrites` 只能在 proto 已安装后生效，不能解决 proto 自身 bootstrap。
- `[tools.node].dist-url` 可切换 Node archive/checksum，但当前 Node plugin 的版本列表仍固定请求 `nodejs.org`；国内直连不能把两者视为同一问题。
- `[tools.pnpm].registry-url` 必须指向 `zz`；三个精确 pnpm tarball 的 `zz` 构造路径已验证可达。
- proto HTTP proxy/root CA 只作用于 proto 请求；代理变量需规范化后注入，禁止以 `allow-invalid-certs=true` 作为自动恢复。
- 资产 cache、checksum、受控 source 全部就绪后才停用旧链路。网络失败不得触发回滚，因为此时尚未产生环境写操作。
- 静态 manifest 只随 CLI 发版修改；补装、修复或重跑不得静默改变用户 default、升级固定 global runtime 或重新选择 provider。
- `--yes` 不能选择保守/激进方案、迁移 provider，也不能授权删除 nvm/fnm 目录或扩大异常脚本处理范围。
