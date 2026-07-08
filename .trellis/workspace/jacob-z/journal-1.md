# Journal - jacob-z (Part 1)

> AI development session journal
> Started: 2026-07-08

---

## 2026-07-08 Session 1: 规划 CLI 工具链统筹工具

### 任务

- **任务路径**: `.trellis/tasks/07-08-cli-env-toolchain-orchestration/`
- **任务标题**: CLI 环境初始化工具增强: bun/fnm/corepack/nrm 统筹
- **状态**: `planning`（三件套已写完，待 review gate → `task.py start` → 进入执行）
- **分支**: `nlab_node_env_initializer-feature-7161-2`（clean）

### 目标（一句话）

把 `nlab-node-env-init` CLI 从"项目名脚手架"改造为**本地 node 工具链统筹工具**，通过子命令引导用户规范化安装/迁移 bun（全局 npm 包源）/ fnm（替代 nvm）/ corepack（bun 全局装，管 pnpm）/ nrm（源管理，默认 npmmirror）。

### 规划决策摘要（5 轮访谈结论）

| # | 决策 |
|---|---|
| Q1 | **子命令形态**：citty subCommands，5 个独立子命令（bun/fnm/corepack/nrm/all），各自可重入、各自探测前置 |
| Q2 | **安装矩阵**：bun=直接下二进制从 npmmirror；fnm=brew→cargo→ghproxy 动态首选；corepack/nrm=`bun add -g`；镜像统一 npmmirror（不依赖 zz 内网） |
| Q3 | **失败策略**：(C) 分级——关键步骤失败 abort，非关键（单个包迁移）warning 继续，收尾打印失败清单 |
| Q4 | **shell 配置**：自动追加标记块（幂等，不删不覆盖块内用户改动）+ 主动删 nvm init 行 + 原子写（不备份）；支持 zsh/bash/fish |
| Q5 | **nvm 迁移**：**全量迁移**所有版本+所有全局包，迁移后**无条件 `rm -rf $NVM_DIR`**，失败包从 npmmirror 重装恢复（不靠 nvm 备份） |

### 终极原则（贯穿全设计）

**彻底迁移，不留备份，不留旧物。** 所有"保留作回滚""留备份"的设计一律否决。运行时数据目录（`~/.bun`/`~/.nrm`/`~/.npm`）不属于"旧架构"，新旧共用，不清。

### 三件套位置

- `prd.md` — 需求/约束/验收（R1-R6 + 终极原则）
- `design.md` — 技术设计（模块布局 `commands/` + `lib/` + `types.ts`/`constants.ts`，零运行时依赖，子命令统一算法，fnm 完整流程，兼容性取舍）
- `implement.md` — 执行计划（13 阶段：0清退→1类型→2run→3network→4detect→5shell→6卸载安装→7failure→8nvm→9commands→10入口→11E2E→12spec）

---

### ▶ RESUME GUIDE（清空上下文后从这里继续）

**当前状态**：规划完成，待激活任务进入执行。

**恢复步骤**：

1. **确认任务**（清空上下文后 session 可能重置，先查）：
   ```bash
   python3 ./.trellis/scripts/task.py current
   ```
   若输出 `.trellis/tasks/07-08-cli-env-toolchain-orchestration` → 任务仍 targeted，继续。
   若输出空或别的 → 直接按路径读三件套（路径稳定），不依赖 target 机制。

2. **读三件套恢复上下文**（按顺序）：
   - `.trellis/tasks/07-08-cli-env-toolchain-orchestration/prd.md`（需求 + 5 决策）
   - `.trellis/tasks/07-08-cli-env-toolchain-orchestration/design.md`（技术设计）
   - `.trellis/tasks/07-08-cli-env-toolchain-orchestration/implement.md`（13 阶段执行计划）

3. **激活任务进入执行**（用户已 review 通过，跳过再次 review gate）：
   ```bash
   python3 ./.trellis/scripts/task.py start 07-08-cli-env-toolchain-orchestration
   ```
   状态转 `in_progress`，进入 Phase 2 执行。若 `start` 报"already started"或类似，说明状态已推进，直接按 implement.md 执行。

4. **执行**：按 `implement.md` 阶段 0→12 顺序实施。每阶段结束跑 `pnpm typecheck && pnpm lint:fix && pnpm test:run`。

**关键提示给恢复后的 AI**：
- 用户已明确所有 5 个规划决策，**不要重新访谈**，直接按三件套执行。
- 若执行中发现 prd/design 缺陷，按 Trellis 工作流回 Phase 1 修 prd/design，再回 Phase 2。
- 子命令"独立不耦合"是用户目标，但工具间有真实运行时依赖（corepack 需 node from fnm），独立性体现为"各自可重入、各自探测前置"。
- 终极原则"彻底迁移零备份"不可妥协——任何"保留备份"的设计都是错的。

---
