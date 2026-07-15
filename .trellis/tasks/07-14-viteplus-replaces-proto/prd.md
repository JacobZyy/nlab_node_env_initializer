# 激进方案：Vite+ 默认安装与完整替换

> 状态：实现完成，用户手工验证通过，准备提交与归档。Codex 按约定未运行自动质量门禁或真实 HOME 迁移。

## Goal

把激进模式收敛为一条无 provider 分叉的完整迁移路径：Vite+ 负责 Node、pnpm 和全部可迁移 global CLI；新环境完整可用后再切换 PATH，最后删除确认安全的旧 Node 管理环境。

Vite+ 版本、default Node、default pnpm 全部采用 Vite+ 上游默认行为。初始化器不得写入固定版本，也不得显式写入 latest；官方 installer 的 npm registry 显式使用 taobao。

## Background

当前实现仍受旧 proto 方案约束：

- src/app.ts:284-353 在检测到 Bun globals 时要求选择 bun 或 vite-plus provider，并允许主流程成功但旧目录保留。
- src/lib/plans/aggressive-execution.ts:42-126 在安装 Vite+ 前先停用旧 Corepack 与 manager shell 初始化。
- src/lib/plans/aggressive-runtime.ts:375-424 使用锁定 Vite+、显式 Current Node 和显式 pnpm/global runtime。
- src/lib/migration/cleanup.ts:4-17 只允许删除 HOME 直属 .nvm 与 .fnm；新方案继续保持 .proto 不进入自动清理。

新方案撤销 provider 分叉、锁定版本和提前切断旧环境等约束，但保留事务、回滚、删除路径校验和 fresh-shell 验证。.proto 明确作为外部遗留目录保留，仅向用户提示。

## Requirements

### R1. Vite+ 是唯一 global provider

- 激进模式不再提供 bun 或 vite-plus provider 选择。
- 删除用户可见的 --global-provider 选项及 UserChoices.globalProvider 状态。
- global migration 只读取当前活动 npm globals 与当前有效 Bun globals；nvm、fnm 仅作为待切换/清理的旧 manager，不扫描其历史 Node 版本。
- 所有符合迁移条件的 global CLI 统一安装到 Vite+ global package store。
- Bun runtime 本身保留；只在 Vite+ global CLI 验证成功后移除已成功迁移的 Bun global package。
- npm、Corepack、pnpm 不作为普通历史 global CLI 迁移；nrm 由 bootstrap 阶段统一安装。

### R2. Vite+ 版本与 default 工具链采用上游默认

- 安装 Vite+ 时不设置 VP_VERSION，不传版本参数，不在常量中锁定 Vite+ 版本。
- 调用官方 installer 及安装完成后的 Vite+ package consumer 时，NPM_CONFIG_REGISTRY/npm_config_registry 均显式使用 taobao（https://registry.npmmirror.com/）。
- 不主动解析或持久化 Vite+ 的 latest 版本。
- 不执行 vp env default，不为 default Node 写入 latest、lts 或精确版本。
- 在无项目版本声明的中性 bootstrap 目录中触发 Vite+ default Node。
- 使用 vp install -g pnpm nrm 安装 default pnpm 与 nrm；不得带版本 suffix，也不得传 --node。
- 安装完成后只读取并记录实际 Vite+、Node、pnpm、nrm 版本，用于 journal 和最终报告；观测值不得反向变成计划输入。
- 已有 Vite+ 绝对路径可执行且基础探测通过时直接复用；仅缺失或损坏时调用上游默认 installer，不主动升级有效安装，也不维护版本策略。
- TTY 下该步骤由初始化器显示持续刷新的计时 spinner；官方 installer 异步执行并捕获输出，避免其静默下载造成无反馈或破坏 spinner。失败时结束 spinner 后进入既有 rollback。

### R3. 执行顺序

激进流程必须按以下顺序执行：

1. 用户选择激进方案。
2. 只读盘点 shell、PATH、旧 manager、Corepack、global CLI 和项目声明；只判断 $HOME/.proto 是否存在。
3. 生成唯一迁移计划、迁移清单、异常清单和精确删除清单。
4. 用户一次性确认完整迁移及删除范围。
5. 创建 journal，备份 shell、旧配置、Vite+ 入口和迁移清单。
6. 在旧 PATH 仍保持权威时复用有效 Vite+，否则以上游默认方式安装 Vite+。
7. 通过 Vite+ env-only setup 建立 default Node，再安装 default pnpm、nrm 并配置 nrm。
8. 通过绝对 Vite+ 路径验证 bootstrap 环境。
9. 安装并验证目标 Node/pnpm 组合。
10. 迁移当前 global CLI 到 Vite+。
11. 原子切换 shell PATH，停用 nvm、fnm shell 初始化，并确保 Vite+ 的 Node/pnpm 路径优先于保留的 proto PATH；不修改旧 Corepack。
12. 在 fresh shell 中验证 Vite+、Node、pnpm、nrm、目标组合和迁移后的 global CLI。
13. 删除已授权且仍通过安全重检的 .nvm、.fnm，并移除已迁移 Bun globals；不处理 .proto。
14. 输出完成、跳过项、删除结果、.proto 保留提示、backup 和 journal。

任何 bootstrap、目标组合或 global CLI 验证失败，都不得切换 PATH 或删除旧目录。

### R4. nrm

- nrm 与 pnpm 一起通过 Vite+ 默认 global install 安装，不指定 nrm 版本与 Node runtime。
- 确保 zz 与 taobao source 存在且 URL 正确。
- 新环境没有既有 current 时 best-effort 选择 zz；已有 current 继续保留。
- nrm 安装、source 配置和 command path 必须在 PATH 切换前通过验证。

### R5. 目标 Node/pnpm

- default 工具链验证后，再配置业务要求的五组目标组合：
  - Node 14.21.3 + pnpm 7.4.1
  - Node 16.19.0 + pnpm 7.4.1
  - Node 20.11.0 + pnpm 9.7.0
  - Node 22.21.0 + pnpm 10.12.4
  - Node 24.15.0 + pnpm 10.12.4
- 这些精确值属于业务 target matrix，不属于 Vite+ 或 default 版本策略。
- 继续通过隔离 fixture 验证项目声明驱动的 Node/pnpm 切换。
- macOS arm64 的 Node 14 兼容处理仍可保留，但应基于实际安装的 Vite+，不能依赖源码内锁定的 Vite+ 版本。

### R6. Global CLI 迁移

- 在任何旧目录删除前，只执行一次当前活动 npm global inventory 与一次有效 Bun global inventory；当前 Node 即使来自 proto，也只通过活动 npm 接口盘点，不遍历 .proto。
- 继续排除非法版本、非 registry source、native addon、engine 不兼容和 bin conflict。
- 每个 package 保留本次 inventory 观测到的精确版本，迁移不得借机升级。
- npm 与 Bun 出现同名同版本时合并；同名不同版本时列入冲突清单并跳过自动迁移，不再计算“最高 SemVer”。
- nrm 从通用迁移 manifest 排除，避免与 bootstrap 安装重复。
- 调用 Vite+ global install 时保留 package 的旧精确版本，但不传 --node；global runtime 由 Vite+ default 上下文决定。
- 每个迁移成功的 bin 必须解析到 Vite+ 路径后，才允许删除来源环境或对应 Bun global package。

### R7. .proto 保留提示

- .proto 完全退出本工具的迁移与清理范围。
- snapshot 仅判断 $HOME/.proto 是否存在，不遍历目录，不调用 proto，不读取 .prototools，不计算大小或 fingerprint。
- 不修改 .proto 内任何 tool、shim、plugin、cache 或配置，不把 .proto 加入删除清单，也不因其内容阻断 aggressive 流程。
- shell cutover 不删除 proto 通用初始化；只保证 Vite+ 的 node、pnpm、nrm 路径优先。fresh shell 若仍解析到 proto，则按普通 PATH 验证失败回滚。
- 检测到 .proto 时，preview 与最终报告固定提示：“检测到 ~/.proto，本工具不会修改或删除该目录；确认不再使用后请自行清理。”
- .proto 保留不属于 partial failure，不改变 aggressive 成功状态。

### R8. 交互与授权

- 交互只保留方案选择和一次最终确认；不再询问 global provider，也不在验证后再次询问 cleanup。
- 最终确认必须展示 Vite+ 默认策略、target matrix、global CLI 清单、异常清单、Bun globals 处理、每个待删除绝对路径以及 .proto 保留提示。
- 交互确认即授权删除展示的路径；计划生成后新增的路径不得自动扩大授权。
- 非交互激进模式仍要求显式 --cleanup-old-env；--yes 不能单独授权删除。
- 删除 --keep-old-env；除明确不处理的 .proto 外，激进模式不再以“.nvm/.fnm 保留”作为正常完成状态。

### R9. 事务与失败语义

- Vite+ 安装属于可逆增量阶段；此时旧 shell/PATH 继续工作。
- shell PATH 切换属于权威切换阶段，只能发生在新环境全部验证后；旧 Corepack 不参与 mutation 或 rollback。
- 删除旧目录属于不可逆 cleanup，只能发生在 fresh-shell 验证后。
- cleanup 前失败必须恢复备份并保留全部旧目录。
- cleanup 阶段失败不得伪装为成功；退出码非零，并报告已删除、未删除和需要人工处理的对象。
- 并发修改检测继续覆盖 shell、Vite+ 入口、nrm 配置和待删除目录资格；不覆盖 .proto。

### R10. 本次验证边界

- 产品运行时内部的 bootstrap、target、global CLI、fresh-shell 验证必须保留；这是删除旧环境的安全门禁。
- Codex 实现完成后不执行 pnpm typecheck、pnpm lint:fix、pnpm test:run、pnpm build 或 Docker E2E。
- Codex 不自动对真实 HOME 运行迁移。
- 与旧语义冲突的现有测试代码可以同步调整，但不运行；最终功能由用户手动验证。

### R11. Package 下载统一使用 taobao

- aggressive 与 conservative 的 npm、Bun、Corepack、Vite+ installer、Vite+ global install、target pnpm、global migration、asset staging 和恢复脚本下载 package 时全部显式使用 https://registry.npmmirror.com/。
- 启动网络探针检查 taobao registry，不再检查 zz registry。
- 仓库 `.npmrc` 与手工/Docker fixture 的 package 下载参数同步使用 taobao；fixture 中的 nrm source 保持原样。
- 本要求只改变 package consumer 下载源，不改变 nrm source 配置、修复与 current 选择策略。

## Acceptance Criteria

- [x] AC-01：激进模式没有 provider prompt、--global-provider 或 Bun provider 分支。
- [x] AC-02：Vite+ 安装、default Node、default pnpm 和 nrm 均未写固定版本或 latest/lts alias。
- [x] AC-03：旧 PATH 在 bootstrap、target matrix 和 global CLI 全部验证前保持权威。
- [x] AC-04：default 工具链先可用，五组 target matrix 后配置且全部走 Vite+ shim。
- [x] AC-05：所有安全 global CLI 迁移到 Vite+；成功迁移的 Bun globals 被移除，Bun runtime 保留。
- [x] AC-06：global inventory 仅来自当前活动 npm 与有效 Bun；没有 nvm/fnm/proto 历史版本遍历或最高 SemVer 选择。
- [x] AC-07：存在 .proto 时只展示固定提示；运行期间没有遍历、读取、写入或删除 .proto 的行为。
- [x] AC-08：fresh shell 验证成功前，.nvm、.fnm 和 Bun globals 均未删除；.proto 在成功或失败路径都保持不变。
- [x] AC-09：一次交互确认覆盖精确迁移与删除清单及 .proto 保留提示；不存在验证后的第二次 cleanup prompt。
- [x] AC-10：失败时旧环境继续可用或被恢复；cleanup 失败返回非零并准确报告。
- [x] AC-11：README、输出和 Trellis spec 不再描述锁定 Vite+、显式 Current default 或可选 global provider。
- [x] AC-12：实现交付附手动验证清单，Codex 未执行自动质量命令或真实 HOME 迁移。
- [x] AC-13：运行时代码、当前 fixtures、README 与 active Trellis spec 的 package registry 全部为 taobao；没有 rcnpm consumer 或探针。
- [x] AC-14：统一下载源没有改变 nrm 的 zz/taobao managed source 与首次 current 策略。
- [x] AC-15：TTY 下 Vite+ installer 静默阶段持续显示计时 spinner；同步子进程不会冻结动画，成功与失败均正确收尾。

## Out of Scope

- 删除 Bun runtime 或整个 .bun。
- 盘点、迁移、修改或删除 .proto 内的任何内容。
- 迁移非当前活动 Node 版本中的历史 global CLI。
- 对 conservative 流程做除统一 package 下载源外的其他修改。
- 修改 sibling curl bootstrap task 的 standalone 发布设计。
- 为 Vite+、default Node、default pnpm 或 nrm 建立初始化器自己的版本策略。
- 由 Codex 执行自动测试、Docker E2E 或真实环境迁移。
