# Implementation Plan

## 1. 状态与交互收敛

- [x] 从 RootCliOptions、UserChoices、preview、output 和 tests 中移除 globalProvider。
- [x] 删除 --global-provider CLI flag 和 Bun/Vite+ provider prompt。
- [x] 删除 --keep-old-env；非交互 aggressive 保留显式 --cleanup-old-env 授权。
- [x] 调整 preview：default 组件只显示“Vite+ 上游默认”，不显示计划版本。

## 2. Vite+ 默认安装

- [x] 重构 src/lib/managers/vite-plus.ts：绝对路径探测有效 Vite+ 并复用，仅缺失/损坏时调用上游默认 installer；不主动 upgrade，不传 VP_VERSION 或版本参数。
- [x] 根据真实手验与用户最终决定统一 registry：installer、Vite+ package consumer、保守模式 consumer、fixtures 与仓库 .npmrc 全部使用 taobao。
- [x] 为 `install-vite-plus` 增加 TTY 计时 spinner；installer 改为异步捕获执行，避免同步 runner 冻结动画，并在失败时输出脱敏关键错误。
- [x] 移除 aggressive 路径对 VITE_PLUS_VERSION、VITE_PLUS_BOOTSTRAP_PNPM_VERSION、VITE_PLUS_ASSETS 的依赖。
- [x] 移除 aggressive 的 fetchCurrentNode 与显式 default Node 设置。
- [x] 创建不受当前项目声明影响的中性 bootstrap 目录。
- [x] 通过绝对 Vite+ 路径执行 env setup --env-only 和 default Node 启动；删除 env on。
- [x] 执行 vp install -g pnpm nrm，不带版本或 --node。
- [x] 将实际观测版本只写入 journal/report，不进入 Preview 或配置。

## 3. nrm bootstrap

- [x] 从通用 migration manifest 排除 nrm。
- [x] 使用 Vite+ nrm 绝对路径补齐 zz、taobao。
- [x] 保留已有 current；无 current 时 best-effort 选择 zz。
- [x] 将 .nrmrc 纳入 backup、hash 与 rollback。

## 4. 五道事务门

- [x] 以 inspect/confirm → additive install → cutover → fresh-shell verify → cleanup/report 组织主流程。
- [x] bootstrap 期间旧 PATH 与旧 Corepack 保持可用。
- [x] default bootstrap 验证后再安装五组 target matrix。
- [x] target matrix 全部验证后再迁移 global CLI。
- [x] global CLI 全部验证后只原子切换 rcfile/PATH。
- [x] 删除 aggressive 路径的 detachCorepack/restoreCorepack 及 modifiedCorepack 状态。
- [x] fresh-shell 验证后才进入 cleanup。
- [x] 更新 PlanPhase 顺序校验和 rollback candidate。

## 5. Global CLI 单 provider

- [x] inventory 仅读取当前活动 npm globals 与 PATH 中有效的 Bun globals；不遍历 nvm/fnm/proto 历史 Node。
- [x] Vite+ 安装保留本次 inventory 的 package 精确版本，但不传 --node。
- [x] npm/Bun 同名同版本合并；同名不同版本列为冲突并跳过，不计算最高 SemVer。
- [x] 删除 aggressive 的 Bun wrapper 与 nlab-global authority 路径。
- [x] 校验每个 migrated bin 归属 Vite+ 且可启动。
- [x] 记录成功迁移的 Bun packages；Vite+ bootstrap 验证后也清理旧 Bun nrm。
- [x] 保留 Bun binary 与 .bun。

## 6. Proto 保留提示

- [x] 复用 snapshot 只判断 $HOME/.proto 是否存在，不新增 proto-cleanup 模块。
- [x] 不调用任何 proto 命令，不遍历、读取、写入或删除 .proto。
- [x] 不从 .proto 历史目录额外收集 global CLI；当前活动 Node 只通过一次活动 npm 调用盘点。
- [x] preview 与最终报告在 .proto 存在时输出固定保留提示。
- [x] 保留 proto 通用 shell 初始化，将 Vite+ block 放在其后以取得 Node/pnpm PATH 优先级。
- [x] fresh shell 若 vp、node、pnpm、nrm 未解析到 Vite+，按权威切换验证失败处理；不得通过修改 .proto 修复。

## 7. Cleanup 与报告

- [x] cleanup 仅支持 HOME 直属 .nvm、.fnm 与已验证的 Bun global packages；.proto 永不进入删除清单。
- [x] exact deletion list 在 final confirmation 后冻结。
- [x] 删除目录和 Bun globals 逐项记录成功/失败。
- [x] cleanup 部分失败返回非零，不回滚其他已完成 cleanup。
- [x] 输出实际 Vite+/default Node/default pnpm/nrm 观测版本。
- [x] 删除 retained/partial-old-environment 作为正常成功状态的文案。

## 8. 文档与旧契约清理

- [x] 更新 README 的 aggressive 说明和示例 flags。
- [x] 更新 .trellis/spec 中锁定 Vite+、显式 Current default、provider choice 等旧约束；明确 .proto 只提示、不处理。
- [x] 更新与旧语义冲突的现有测试代码和 fixtures，但不运行测试。
- [x] rg 检查源码、文档中的 globalProvider、--global-provider、--keep-old-env、锁定 Vite+ aggressive 语义残留。

## 9. 用户手动验证交付

Codex 实现阶段明确不执行：

    pnpm typecheck
    pnpm lint:fix
    pnpm test:run
    pnpm build
    ./test/docker-e2e.sh
    任何针对真实 HOME 的 nlab-node-env-init aggressive 执行

实现完成后交付手动检查清单，至少覆盖：

- 交互只出现 mode 与 final confirmation。
- Preview 不出现固定 Vite+、default Node、default pnpm 或 latest/lts alias。
- 已有有效 Vite+ 被复用；仅缺失/损坏时运行默认 installer。
- Vite+/default Node/default pnpm/nrm 先安装并可用。
- 五组 target matrix 后安装且可切换。
- Bun globals 迁移到 Vite+，Bun runtime 保留。
- 非当前 Node 版本中的历史 npm globals 不参与迁移。
- 存在 .proto 时 preview 与最终报告出现固定提示，目录内容保持不变。
- 不论 .proto 内有哪些工具，都不阻断 aggressive 流程；fresh shell 仍验证 Vite+ PATH 权威。
- fresh shell 的 vp/node/pnpm/nrm/global CLI 均来自 Vite+。
- 失败路径不提前切换 PATH、不提前删除旧环境。
- aggressive 与 conservative 所有 package consumer 下载均显式使用 https://registry.npmmirror.com/。
- 启动探针显示 taobao-registry；nrm source 与 current 行为保持原样。
- 当前 runtime、fixtures、README 与 active spec 不再包含 rcnpm consumer。

## 10. 风险与回滚点

- 上游默认 installer 行为可能随版本变化；仅在 Vite+ 缺失/损坏时调用，并以实际命令路径为准。
- 中性 bootstrap 目录若泄漏项目声明，会破坏“上游默认”语义。
- 保留的 proto shell 初始化可能重新抢占 PATH；Vite+ block 必须排在其后，并以 fresh-shell command path 验证兜底。
- Bun global 删除必须限定为本次已迁移且验证成功的 package。
- cleanup 不可逆；.nvm、.fnm 的路径授权与安全重检任一不一致都必须拒绝删除。
- 不运行自动检查会把类型、lint、测试回归风险移交给用户；交付摘要必须明确这一点。

## 11. 执行记录

- active task 已切换为 `07-14-viteplus-replaces-proto`，状态保持 `in_progress`，等待用户手工验证。
- 2026-07-15 用户确认手工验证通过；任务进入提交与归档阶段。
- 用户现有未跟踪 `.node-version` 未修改、未覆盖、未删除；中性 bootstrap 使用独立 stage 目录。
- 实现阶段未运行自动质量命令、Docker E2E 或真实 HOME 迁移。
- 2026-07-15 首次用户手验在官方 installer 阶段失败：旧内网源的 vite-plus metadata 返回 302，而 installer metadata 请求未跟随跳转；用户最终决定所有 package consumer 下载统一使用 taobao，nrm source 配置不变。
- 统一 package 下载源后同步扩展到 conservative adapter env、Bun/Corepack、local reset restore helper、manual/Docker fixtures 与仓库 `.npmrc`；nrm 配置未改，历史 archive/research 保留原始记录。
