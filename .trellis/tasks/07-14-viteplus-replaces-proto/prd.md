# Vite+ 替换 proto

> 状态：规划中。用户已确认激进模式改用 Vite+；未经最终评审不得执行 `task.py start`。

## 1. 目标

把激进模式的 Node/pnpm 与全局 JavaScript CLI 管理底座从 proto 替换为 Vite+，保留现有网络门禁、旧环境盘点、迁移、事务回滚和独立清理授权。

保守模式继续复用 nvm/fnm，不因本任务改变五组 Node/pnpm matrix 或 Corepack/npm provider 规则。

## 2. 已确认产品边界

- Node 与 pnpm 版本继续独立解析，不建立固定绑定关系。
- Node 14.21.3、16.19.0 仍属于 legacy 兼容组合，不作为 Vite+ 全功能运行环境。
- 进入限定 Node 14/16 的项目时，保证 Vite+ 自动切换到该 legacy Node；离开或进入高版本项目后，保证按新上下文自动切回对应 Node。
- pnpm 与 Node 分别按各自项目声明解析：声明 pnpm 版本时自动切到声明版本；未声明 pnpm 时默认采用 latest。
- 每次上下文切换只验证目标 `node`、`pnpm` 的版本和 shim 来源正确。
- 不保证 Node 14/16 下所有 `vp` 命令、Vite+ 前端工具链或任意第三方 package 正常运行。
- 不为旧 Node 编写 Vite+ compatibility wrapper、polyfill、patch 或降级实现；切换后的 Node/pnpm/package 行为遵循各自上游兼容范围。
- Vite+ 运行时不直接读取 `.nvmrc`；需要迁移时仅做窄范围 `.nvmrc` → `.node-version` 兼容处理，不调用会重写前端工具链的完整 `vp migrate`。
- Vite+ 0.2.4 隔离 spike 已验证 Node/pnpm 项目上下文自动切换；详细证据见 `research/viteplus-capability-spike.md`。
- 原生 macOS arm64 Vite+ 无法直接安装 Node 14.21.3，因为上游无 `darwin-arm64` archive；fnm 1.39.0 与当前 nvm 会对 Node `<16` 自动选择 `darwin-x64`，由 Rosetta 执行。
- Vite+ 0.2.4 没有自动 fallback，但隔离 spike 已验证：用同版本 x64 Vite+ binary 在 Rosetta 下把 Node 14 x64 预装进同一 `VP_HOME` 后，正式 arm64 shims 可在 Node 14 x64 与 Node 16+/24 arm64 之间自动往返，pnpm 也按项目声明正确解析。

## 3. 需求

### R1. proto 完整退出目标架构

- 激进模式的新 manager、默认 global provider、资产 consumer、计划步骤、报告和 shell 权威入口改为 Vite+。
- 新执行路径不得安装 proto、proto plugin、写 `.prototools` 或新增 `PROTO_*` 环境变量。
- 保留对设备上已有 proto 的只读盘点；迁移时停用其 shell/PATH 权威入口并保留 `.proto` 目录，只报告手工处理建议。自动删除授权不得扩张到 `.proto`。
- 用户可见 CLI 仍只有根命令 `run()`；不得新增 Vite+/proto subcommand 或旧入口 alias。

### R2. Vite+ 版本与资产门禁

- 选择并锁定经过兼容 spike 的精确 Vite+ 版本及平台资产，覆盖 macOS/Linux x64/arm64。
- macOS arm64 正式安装原生 Vite+；Node 14 额外门禁同版本 x64 CLI asset 与 Rosetta，并仅在初始化阶段用 x64 shim 把 `darwin-x64` Node 14 预装进同一 `VP_HOME`。Node 16+ 继续使用原生 arm64 archive。
- Vite+ 安装资产、Node archive/checksum、pnpm 下载以及 global package 必须在 backup/mutation 前通过对应 consumer 验证。
- Node 使用 npmmirror；package 与 Vite+ npm 资产使用 `zz`。所有网络请求继承本次 proxy 环境。
- required consumer 失败时保持 `blocked`，不得提供强制绕过。

### R3. Node/pnpm 管理

- Vite+ 安装五组 matrix Node，并安装时解析一个精确 Current Node 作为初始 default/global CLI runtime。
- 已有有效 Vite+ default 时复用；首次安装或无效时才设置本次锁定的 Current Node。重跑不得纠正用户后续选择。
- pnpm 版本由项目 `packageManager` 或 `devEngines.packageManager` 独立解析；声明存在时必须采用声明版本，不得因 Node 版本改变而静默改写。
- 项目没有 pnpm 版本声明时使用当时可解析的 latest pnpm；该 latest 不写入静态 Node/pnpm 绑定表，也不承诺跨时间固定。
- 需要预热的 matrix pnpm 版本通过隔离 fixture 触发 Vite+ 官方解析/下载路径，不调用未公开内部目录或私有 API。

### R4. 项目上下文自动切换

- `vp`、`node`、`pnpm` 必须来自 Vite+ 自有 standalone/shim 路径，而不是某个 Node 版本的 global bin。
- 使用至少三个隔离项目 fixture：Node 14 + 指定 pnpm、Node 16 + 指定 pnpm、高版本 Node + 指定高版本 pnpm。
- 依次进入三个项目并返回，必须证明 `node --version` 与 `pnpm --version` 每次自动跟随当前项目声明，不残留上一项目状态。
- 增加一个只声明 Node、不声明 pnpm 的 fixture，证明 Node 正确切换且 pnpm 解析为 latest。
- 该验证只覆盖版本解析、自动下载、shim 切换及来回切换，不扩展为 Node 14/16 下 `vp install`、`vp build`、`vp test`、`vp check`、`vp run` 等全命令兼容测试。

### R5. 全局 CLI 迁移

- 继续按旧 Node 全量盘点、SemVer 去重和异常清单迁移标准 registry package；排除 npm、Corepack、pnpm。
- Vite+ provider 使用 `vp install -g --node <locked-current>`，让 JavaScript bin 固定使用安装时 Current Node；不得依赖当前 legacy 项目 Node。
- 已有有效 Bun global 方案时仍可由用户选择 Bun；无有效 Bun 时默认 Vite+ 或取消。
- git/file/workspace link、非法版本、native addon、engine 不兼容和 bin 冲突继续只报告，不猜测迁移。

### R6. 事务、清理与重跑

- 顺序保持：只读盘点 → 用户选择 → 全资产门禁 → backup → 停用旧 manager → 安装/配置 Vite+ → 迁移 → fresh-shell verify → 独立清理授权。
- 失败必须恢复 rcfile、旧 hook 和迁移前状态；verified 前不删除任何旧 manager 目录。
- 自动清理继续只允许 verified 后、独立授权删除 `$HOME/.nvm`、`$HOME/.fnm`；已有 `.proto` 始终保留。
- `--yes` 不授权删除；非交互清理仍需独立参数。
- 重跑必须幂等，保留用户 default、provider 选择和未处理异常。

## 4. 验收标准

- [ ] AC-01：激进模式代码、测试和用户输出不再把 proto 作为目标 manager/provider/asset consumer。
- [ ] AC-02：Vite+ 精确版本及实际 Node、pnpm、global package consumers 在首个 mutation 前验证；失败为零环境写入。
- [ ] AC-03：五组 matrix Node/pnpm 均由 Vite+ 路径得到目标精确版本，Node/pnpm 声明保持独立。
- [ ] AC-04：Node 14、Node 16、高版本 Node 项目之间来回进入，`node` 与已声明的 `pnpm` 均自动切到各自声明版本，且实际命令来自 Vite+ shim；macOS arm64 下另断言 Node 14=`x64`、Node 16+=`arm64`。
- [ ] AC-05：项目未声明 pnpm 时采用 latest；测试只断言其等于测试开始时解析并记录的 latest，不把动态 latest 硬编码进 matrix。
- [ ] AC-06：测试明确不把 Node 14/16 下全部 `vp` 命令列为产品保证。
- [ ] AC-07：迁移后的 Vite+ global JavaScript CLI 使用锁定 Current Node，切换 matrix Node 后仍可发现并执行。
- [ ] AC-08：已有 proto 仅作为 legacy 来源被盘点并停用 shell/PATH 入口；`.proto` 目录不自动删除，报告中给出手工处理建议。
- [ ] AC-09：`.nvmrc` 兼容使用窄迁移路径，不能借机运行完整 `vp migrate` 改写项目工具链。
- [ ] AC-10：现有网络、事务、回滚、shell、global migration 和 Docker E2E 质量门禁继续通过。
- [ ] AC-11：源码、测试、README、spec 中不存在仍把 proto 描述为激进模式目标的残留契约。

## 5. 暂不包含

- Node 14/16 下 Vite+ 前端 build/test/lint/format/task runner 的兼容保证。
- 修复 Vite+、Node、pnpm 或第三方 package 的上游兼容问题。
- 自动删除 `$HOME/.proto` 或任何 `.nvm`/`.fnm` 之外的 manager 目录。
- 把 Vite+ 扩展成 Python/Rust/Go 等通用 toolchain manager。
- 运行完整 `vp migrate` 迁移业务项目的 Vite/Vitest/ESLint/Prettier 配置。
- 修改保守模式 manager/provider 决策。
- 当前 sibling 任务 `07-14-curl-bootstrap-standalone-entry` 的 standalone 发布实现。
