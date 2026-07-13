# 保守方案原稿

> 状态：讨论稿。本文是保守方案基础事实源；讨论期间先维护本文，PRD/design 后续从三份基础原稿统一收敛。

## 1. 目标

保留用户现有 Node 管理方式，只补齐服务器要求的 Node/pnpm 精确版本组合，并保证自动切换和 nrm 可用。

当前落地范围沿用仓库现状：macOS/Linux 下的 zsh、bash、Fish；Windows native 不在本轮方案内。

服务器基线：

| Node | pnpm |
|---|---|
| 14.21.3 | 7.4.1 |
| 16.19.0 | 7.4.1 |
| 20.11.0 | 9.7.0 |
| 22.21.0 | 10.12.4 |
| 24.15.0 | 10.12.4 |

五组关系作为静态 manifest 内置在 CLI bundle 中，随 CLI 发版审计和更新；运行时不拉取远程 manifest。Node 14/16 仅用于匹配服务器 legacy 环境，不作为推荐版本，也不能被自动设为 default。

## 2. 核心规则

保守方案没有默认入口。CLI 完成只读诊断后，只有用户明确选择保守方案才进入本文流程；取消、中断或非交互模式缺少方案参数时不修改环境。

CLI 入口公共网络检测必须先通过：失败时提示用户开启 Clash/VPN，并允许安全粘贴 proxy 环境变量；变量只作用于本次 CLI 与子进程。本文流程继承该网络会话，具体规则以《网络处理方案原稿》为准。

### 2.1 前置诊断

- 记录操作系统、CPU 架构、当前 shell，以及 zsh/bash/Fish 相关 rcfile。
- 探测 nvm、fnm、proto、Bun、Node、npm、pnpm、Corepack、nrm 的版本、实际路径、安装来源和 PATH 优先级；报告同名命令重复与抢占。
- 只检查五个基线 Node 是否安装，不枚举、不报告表外 Node。对每个已安装基线 Node 独立探测 npm、pnpm、Corepack 和 binary 路径。
- Corepack 状态必须分为：未安装、已安装但未启用 pnpm shim、已启用且实际接管 pnpm。判断依据是目标 Node 下 `pnpm` / `pnpx` 的实际来源，不能用当前 shell 或其他 Node 的结果代替。
- 探测 `.nvmrc` / `.node-version` 自动切换 hook、本项目 marker、proto/Corepack shim、`NVM_DIR`、`FNM_DIR`、`PROTO_HOME`、`PNPM_HOME`、npm global prefix。
- 读取当前目录可见的 `.nvmrc`、`.node-version`、`packageManager`、`engines`、`devEngines`，并报告现状与保守方案的冲突。
- 探测 Node mirror、package registry、proxy、企业 CA、nrm sources；完整网络行为以《网络处理方案原稿》为准。
- 诊断阶段只读，不写 rcfile、不改变 default、不卸载工具、不删除目录。

### 2.2 执行规则

1. 只检测和处理基线中的五个 Node；其他 Node 不枚举、不修改。
2. 已有单一 nvm 或 fnm 时复用；两者都没有时安装 fnm；nvm 与 fnm 同时存在时展示冲突并让用户选择；已有 proto 时转激进方案确认，用户可取消全部修改。
3. 检测并复用有效的 `.nvmrc` 自动切换；缺失时写入带 marker、可回滚的 shell hook。
4. 每个目标 Node 独立判断 pnpm 是否正由 Corepack shim 接管：
   - 是：使用与该 Corepack 版本兼容的命令预装映射 pnpm。
   - 否：使用该 Node 自身的 npm 执行 `npm install -g pnpm@<version>`。
   - Corepack 下载失败时按网络故障处理：应用 `zz` registry、已有代理和 Node env-proxy 配置后重试；仍失败则报告，不停用 Corepack、不回退 npm global。
   - 五个 Node 允许混合使用 Corepack 与 npm global；不能要求统一 provider。
5. nrm 必装：
   - 已有 nrm 在五个目标 Node 下均可用时复用。
   - Bun 只有在可运行、global bin 位于有效 PATH 时才算可用；此时询问安装到 Bun global（推荐）或每个目标 Node。
   - 没有 Bun 时，不额外安装 Bun；在每个目标 Node 下安装经过验证的兼容 nrm，不能统一安装 registry `latest`。
   - 非交互模式必须显式指定 nrm provider；`--yes` 不能替用户选择。
   - 多份 nrm binary 必须共享一致配置，不能生成互相冲突的 sources。
6. 初始化器自身安装包时显式使用 `zz`；预置并验证 nrm 的 `zz`、`taobao` 源。首次安装 nrm 默认 `zz`；已有 nrm 不切 current registry，用户后续切换也不干预。重跑只补齐缺失 source。
7. 不卸载现有管理器，不迁移全局包，不改变基线外 Node。
8. 有项目版本声明时按声明切换；无声明时使用 nvm/fnm default。复用已有有效 default；仅在新装管理器或 default 缺失/失效时设置 24.15.0。用户后续修改后不得被 CLI 重置。
9. 任何 shell hook、Corepack shim 或管理器状态修改前，先完成完整下载链预检和资产缓存。网络失败直接停止，不改变旧环境。
10. 所有写操作必须幂等：marker、版本、source、default 和安装状态满足时跳过；失败后保留已完成项、失败项、实际 source 和可执行重试命令。

## 3. 交互流程

```mermaid
flowchart TD
    START(["启动保守方案<br/>已通过 CLI 公共网络检测"]) --> PREFLIGHT["只读检测<br/>Shell、PATH、代理、镜像<br/>nvm、fnm、proto、Bun、nrm"]

    PREFLIGHT --> HAS_PROTO{"检测到 proto?"}
    HAS_PROTO -- "是" --> PROTO_ROUTE["提示：proto 不进入保守方案"]
    PROTO_ROUTE --> PROTO_CHOICE{"转激进方案?"}
    PROTO_CHOICE -- "是" --> AGGRESSIVE(["进入激进方案确认流程"])
    PROTO_CHOICE -- "否" --> CANCEL(["取消，不修改环境"])

    HAS_PROTO -- "否" --> MANAGER_STATE{"nvm / fnm 状态"}
    MANAGER_STATE -- "仅 nvm" --> USE_NVM["保留并使用 nvm"]
    MANAGER_STATE -- "仅 fnm" --> USE_FNM["保留并使用 fnm"]
    MANAGER_STATE -- "都没有" --> PLAN_FNM["选择 fnm 作为待安装管理器"]
    MANAGER_STATE -- "nvm + fnm" --> PICK_MANAGER{"用户选择本次管理器"}
    PICK_MANAGER -- "nvm" --> USE_NVM
    PICK_MANAGER -- "fnm" --> USE_FNM
    PICK_MANAGER -- "取消" --> CANCEL

    USE_NVM --> NETWORK_GATE
    USE_FNM --> NETWORK_GATE
    PLAN_FNM --> NETWORK_GATE
    NETWORK_GATE{"完整下载链可达<br/>或本地 cache 完整?"}
    NETWORK_GATE -- "否" --> NETWORK_STOP(["停止：输出失败端点与重试命令<br/>不修改旧环境"])
    NETWORK_GATE -- "是" --> PREFETCH["预下载并校验所需资产<br/>fnm、Node、pnpm、nrm"]
    PREFETCH --> NEED_FNM{"需要新装 fnm?"}
    NEED_FNM -- "是" --> INSTALL_FNM["从受控源安装 fnm"]
    NEED_FNM -- "否" --> SHELL_CHECK
    INSTALL_FNM --> SHELL_CHECK
    SHELL_CHECK{"已有有效的 .nvmrc 自动切换?"}
    SHELL_CHECK -- "是" --> KEEP_HOOK["复用现有 Shell hook"]
    SHELL_CHECK -- "否" --> WRITE_HOOK["写入带 marker 的自动切换配置"]
    KEEP_HOOK --> MATRIX_START
    WRITE_HOOK --> MATRIX_START

    subgraph MATRIX["逐项处理服务器预装表；忽略表外 Node"]
        MATRIX_START["读取下一组 Node / pnpm 映射"] --> NODE_INSTALLED{"目标 Node 已安装?"}
        NODE_INSTALLED -- "否" --> INSTALL_NODE["用选定管理器安装目标 Node<br/>使用 Node 国内镜像"]
        NODE_INSTALLED -- "是" --> ENTER_NODE["进入目标 Node 独立执行环境"]
        INSTALL_NODE --> ENTER_NODE

        ENTER_NODE --> PNPM_MATCH{"pnpm 版本与来源已满足?"}
        PNPM_MATCH -- "是" --> VERIFY_PAIR["验证 node / pnpm<br/>版本、路径、来源"]
        PNPM_MATCH -- "否" --> COREPACK_ACTIVE{"该 Node 的 Corepack<br/>正在接管 pnpm?"}
        COREPACK_ACTIVE -- "是" --> COREPACK_INSTALL["用兼容该版本的 Corepack 命令<br/>预装并激活映射 pnpm"]
        COREPACK_INSTALL --> COREPACK_OK{"Corepack 预装成功?"}
        COREPACK_OK -- "是" --> VERIFY_PAIR
        COREPACK_OK -- "否" --> NETWORK_RETRY["诊断 DNS、TLS、代理、registry<br/>应用 zz 与 Node env-proxy 后重试"]
        NETWORK_RETRY --> RETRY_OK{"重试成功?"}
        RETRY_OK -- "是" --> VERIFY_PAIR
        RETRY_OK -- "否" --> RECORD_FAILURE["保留 Corepack 管理状态<br/>记录网络错误和重试命令"]
        COREPACK_ACTIVE -- "否" --> NPM_INSTALL["使用该 Node 自身 npm<br/>install -g pnpm@映射版本"]
        NPM_INSTALL --> NPM_OK{"npm global 安装成功?"}
        NPM_OK -- "是" --> VERIFY_PAIR
        NPM_OK -- "否" --> RECORD_FAILURE
        VERIFY_PAIR --> MORE_PAIR{"还有映射未处理?"}
        RECORD_FAILURE --> MORE_PAIR
        MORE_PAIR -- "是" --> MATRIX_START
    end

    MORE_PAIR -- "否" --> DEFAULT_READY{"已有有效 nvm/fnm default?"}
    DEFAULT_READY -- "是" --> KEEP_DEFAULT["保留用户 default"]
    DEFAULT_READY -- "否" --> SET_DEFAULT["设置初始 default：24.15.0"]
    KEEP_DEFAULT --> NRM_READY
    SET_DEFAULT --> NRM_READY
    NRM_READY{"现有 nrm 在五个目标 Node 下<br/>均可发现、可执行且配置正确?"}
    NRM_READY -- "是" --> REUSE_NRM["复用现有 nrm"]
    NRM_READY -- "否" --> HAS_BUN{"检测到可用 Bun?"}
    HAS_BUN -- "是" --> NRM_LOCATION{"选择 nrm 安装位置"}
    NRM_LOCATION -- "Bun global，推荐" --> NRM_BUN["Bun global 安装一份 nrm"]
    NRM_LOCATION -- "每个目标 Node" --> NRM_NODES["在五个目标 Node 下<br/>分别安装兼容 nrm"]
    HAS_BUN -- "否" --> NRM_NODES

    REUSE_NRM --> REGISTRY
    NRM_BUN --> REGISTRY
    NRM_NODES --> REGISTRY
    REGISTRY["配置并验证 Node mirror、zz、taobao<br/>首次安装默认 zz，后续不干预切换"] --> SHELL_VERIFY["在新 Shell 中验证自动切换"]
    SHELL_VERIFY --> FINAL_VERIFY["依次验证五组 Node / pnpm<br/>以及 nrm 跨版本可用性"]
    FINAL_VERIFY --> HAS_FAILURE{"存在失败项?"}
    HAS_FAILURE -- "否" --> SUCCESS(["完成：输出环境摘要"])
    HAS_FAILURE -- "是" --> PARTIAL(["部分完成：输出失败清单<br/>重试与恢复命令"])
```

## 4. 已确认网络前提

不建设 fnm binary 公司镜像，也不承诺国内无代理 bootstrap。空机器安装 fnm 时，通过 CLI 启动阶段验证过的 Clash/VPN proxy 访问官方 installer 与最终 GitHub Release；proxy 失效则停止，不修改旧环境。

## 5. 已知落地约束

- nrm 当前版本要求 Node `>=18`，Node 14/16 路径必须固定兼容旧版并做实际运行测试。
- Bun global 只提供共享安装目录，不保证使用 Bun runtime。当前机器的 Bun global `nrm` 仍是 `#!/usr/bin/env node`；切到 Node 14 后会由 Node 14 执行。因此保守方案选择 Bun provider 时，也必须安装兼容 Node 14 的 nrm，或另行引入固定 runtime wrapper。
- Corepack 命令不能只按 Node 大版本硬编码；应探测当前 Corepack 支持 `prepare` 还是 `install -g`，并在隔离目录验证，避免当前仓库 `packageManager` 干扰结果。
- Corepack 是否存在或捆绑不能仅按 Node 版本推断；Node 25 起不再随 Node 捆绑，更说明必须以每个目标 Node 的实际 binary/shim 状态为准。
- Corepack 不读取 npm 的 registry/proxy 配置作为完整替代。调用时需显式传入 `COREPACK_NPM_REGISTRY=zz`；检测到代理时，为支持该能力的 Node 启用 `NODE_USE_ENV_PROXY=1`，否则输出版本对应的代理限制。
- npm global 安装 pnpm 前必须确认 Corepack shim 未占用目标 bin；否则安装可能因覆盖冲突失败。
- 五组 Node/pnpm 需在独立 fixture 中验证，不能只在当前仓库验证当前 `packageManager`。
- shell hook、Node 安装、pnpm 安装和 registry 修改必须逐步记录，支持失败后重跑，不依赖一次性全成功。
- Node 安装命令显式使用 `https://npmmirror.com/mirrors/node/`；npm/Corepack 显式使用 `zz`。不得依赖用户 current registry 或海外默认源。
- fnm installer 最终下载 GitHub Release。必须使用本次 CLI 已验证的 Clash/VPN proxy 预检最终 asset，而非只检查 `fnm.vercel.app`；proxy 失效时不得进入写操作。
- 网络门禁需验证 redirect、tarball、传递依赖、平台可选包与 checksum；binary/archive 在临时 cache 完成 SHA-256 校验，npm package 通过 staged install 物化 cache 并校验 registry integrity。失败后 shell hook、default、Corepack 与现有管理器状态保持不变。
- 代理同时识别大小写环境变量，只注入本次子进程。企业 CA 使用受控证书；禁止自动关闭 TLS 校验。
- 静态 manifest 只随 CLI 发版修改；补装或重跑不得静默改变 default、删除旧版本或覆盖用户选择。
- `--yes` 不能选择保守/激进方案、nvm/fnm 冲突结果或 nrm provider，也不能扩大任何删除范围。
- 完成摘要必须包含实际 manager、五组 Node/pnpm 版本与 binary 路径、Corepack/npm provider、自动切换、Node mirror、package registry、nrm sources、失败与手动恢复项。
