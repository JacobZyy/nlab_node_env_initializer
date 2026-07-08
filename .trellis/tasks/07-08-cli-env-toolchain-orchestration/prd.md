# CLI 环境初始化工具增强: bun/fnm/corepack/nrm 统筹

## Goal

把 `nlab-node-env-init` 从"项目名脚手架"改造为**本地 node 工具链统筹 CLI**:通过子命令形式,引导用户在本地（重点照顾中国内地网络）规范化安装/迁移四类工具——bun（全局 npm 包源）、fnm（node 版本管理，替代 nvm）、corepack（通过 bun 全局安装，管理 pnpm）、nrm（npm 源管理，默认 zz 源）。

## User Value

- 一键规范化团队 node 工具链，消除"nvm 多版本 / 手装 corepack / 源乱配"导致的协作问题。
- 平滑迁移 nvm → fnm，不丢全局包、不丢默认版本。
- 中国内地网络下所有下载走镜像，不卡 GitHub Release / npm 官方源。

## Confirmed Facts

- 现状 `src/index.ts` 是项目名脚手架骨架，与目标完全无关，需要重建。
- 项目栈：citty / @clack/prompts / consola / picocolors / tsdown（zero-dep bundle）/ Vitest。
- spec 约定：单入口 CLI，文件超 ~300 行或 3+ 关注点时拆 `src/` 子模块；kebab-case 文件名；named exports；UPPER_SNAKE 常量。
- Node 25.x 已把 corepack 从内置移除 → corepack 必须由 bun 全局安装。
- 工具间存在真实依赖：bun（curl）→ fnm（提供 node 运行时）→ corepack（需 node 运行）→ pnpm → nrm。

## Requirements

### R1 执行模型：子命令

- 采用 citty `defineCommand` + `subCommands` 形态，每个工具一个独立子命令：
  - `nlab-node-env-init bun`
  - `nlab-node-env-init fnm`
  - `nlab-node-env-init corepack`
  - `nlab-node-env-init nrm`
  - （可选）`nlab-node-env-init all` —— 按依赖顺序串跑全部。
- 每个子命令独立可重入、独立探测前置、独立测试。
- 保留顶层 `--yes` 跳过确认、`--help`。
- 跨子命令状态（如 fnm 提供的 node 路径）通过**实时探测**获得，不靠内存传递。

### R2 交互：探测→提示→卸载→安装

- 每个子命令先探测目标工具是否已存在，以及通过何种途径安装（brew / cargo / curl / npm-global / nvm-node-global / node-bundled）。
- 若已存在且安装途径≠本 CLI 认定的首选途径，提示用户"将替换 <现有> 为 <首选> 工具/安装方式"，确认后卸载再装。
- 若已存在且途径正确，跳过（idempotent）。
- 若不存在，直接安装。
- `--yes` 时按推荐策略自动决策，不交互。

### R3 中国内地网络（全部走 npmmirror，不依赖 zz）

- **二进制/bootstrap 下载**：统一走 npmmirror 公网镜像。
  - bun：直接下二进制 zip 从 `https://registry.npmmirror.com/-/binary/bun/latest/bun-<os>-<arch>.zip`，解压到 `~/.bun/bin`（自写 ~30 行下载逻辑，不用 bun.sh curl 脚本）。
  - fnm：优先 brew（配 USTC mirror）/ cargo（配 USTC crates mirror）；都不可用回落 npmmirror `-/binary/fnm`（若无）则 ghproxy 代理 GitHub Release。
  - corepack / pnpm / nrm：通过 `bun add -g` 安装，bun 的全局 registry 配成 npmmirror。
- **工作源（nrm 管理的 npm 默认源）**：nrm 默认源 = npmmirror `https://registry.npmmirror.com/`（与二进制下载源一致，统一一个公网镜像，不引入 zz 内网依赖）。
- 不假设用户有代理；提供 `--registry <url>` 覆盖下载镜像源。

### R4 失败中止策略：分级 + 失败清单汇总

- **关键步骤**（失败即 abort，打印修复指引）：
  1. 工具主二进制下载/安装（bun / fnm / corepack / nrm 本体）。
  2. shell 配置写入（fnm env 注入失败 → node 不可用 → 后续全废）。
  3. nvm 探测与版本枚举（信息不全无法规划迁移）。
- **非关键步骤**（失败仅 warning，继续）：
  1. 单个全局包迁移（nvm → fnm 重装某包失败）。
  2. 默认版本对齐（`fnm default` 失败）。
  3. nrm 源写入失败。
- **收尾输出**：每个子命令结束前，若有非关键步骤失败，打印 **失败清单**（结构化表格：步骤 / 目标 / 错误原因 / 建议手动修复命令），让用户能逐条跟进。
- 关键步骤 abort 时也输出"已完成的步骤"清单，方便用户重跑时知道从哪续。

### R5 nvm → fnm 平滑迁移（`fnm` 子命令专属，全量迁移 + 清理）

- **目标**：把 nvm 的**所有版本 + 所有全局包**完整迁移到 fnm，迁移成功后**清理 nvm**（不保留）。
- **探测**：枚举 `$NVM_DIR/versions/node/*`，对每个版本读 `npm ls -g --depth=0 --json` 拿到全局包清单。
- **一次性确认**（非 `--yes` 模式）：展示汇总后 confirm 一次，不再逐包选择：

```
检测到 nvm 已安装 3 个 node 版本:
  v18.20.0  → 5 个全局包
  v20.15.0  → 8 个全局包  (当前默认)
  v22.5.0   → 3 个全局包
总计: 3 版本, 16 个全局包, 预计 ~2min
迁移完成后将禁用 nvm 并删除 $NVM_DIR (~2.3GB)。
确认开始? [y/n]
```

- **迁移执行**：对每个版本：
  1. `fnm install <version>`
  2. 对该版本所有全局包：`fnm exec --using=<version> npm i -g <pkg@ver>`
- **默认版本对齐**：`fnm default <原 nvm alias default 版本>`。
- **shell 配置**：注释 nvm init 行，追加 `fnm env` 注入（写入方式见 R6）。
- **nvm 清理（关键 · 彻底迁移不留备份）**：
  - 迁移执行完（**无论有无失败**）→ 一律 `rm -rf $NVM_DIR`。
  - 失败的包**不靠 nvm 恢复**，而是从 npm registry（npmmirror）重装——包的源头是 registry，nvm 只是中转。失败清单里附 `fnm exec --using=<v> npm i -g <pkg>` 手动重装命令。
- **失败处理**：单个包迁移失败 → 进 R4 失败清单（含手动重装命令），不阻塞其他包/版本，也不阻塞 nvm 清理。

## Acceptance Criteria

- [ ] `nlab-node-env-init <tool>` 四个子命令可独立运行，各自完成探测→（可选卸载）→安装→验证。
- [ ] 子命令幂等：重复运行不报错、不重复安装。
- [ ] `--yes` 模式下全程无交互，按推荐策略执行。
- [ ] nvm 存在时，`fnm` 子命令能列出待迁移的版本+全局包清单供用户确认，迁移后 `fnm list` 与原 nvm 版本集一致。
- [ ] 所有外网下载在无代理环境下能完成（镜像生效）。
- [ ] `pnpm typecheck` / `pnpm lint:fix` / `pnpm test:run` 全绿。
- [ ] 每个子命令核心逻辑有单测（探测/迁移清单生成等纯函数优先）。

## Out of Scope

- Windows 支持（仅 macOS / Linux）。
- volta / asdf / n 等其他 node 版本管理器的迁移（仅 nvm）。
- 自动删除 `$NVM_DIR`（仅提示）。
- CI 环境（假设交互式终端；`--yes` 仅供脚本化，不做完整 CI 适配）。

### R6 shell 配置写入（彻底模式 · 无备份）

- **原则**：彻底迁移，不留备份，不留旧物。rcfile 也不备份（用户自担风险，依赖自己的版本控制/Time Machine）。
- **写入安全**：虽不备份，但写入用**原子操作**（写临时文件 → `rename` 覆盖），避免半写崩溃导致 rcfile 损坏。
- **写入方式**：标记块追加，幂等（块存在则跳过，不删不覆盖块内用户改动）。
- **nvm init 行处理**：**主动删除**（非注释）。正则匹配并移除以下三类行：
  - `export NVM_DIR=...`
  - `[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"`（含变体）
  - `[ -s "$NVM_DIR/bash_completion" ] && \. "$NVM_DIR/bash_completion"`（含变体）
- **confirm 策略**：非 `--yes` 模式下，shell 写入前单独 `p.confirm()` 一次（展示 rcfile 路径 + 将写入/删除的内容）；`--yes` 直接写。
- **shell 检测矩阵**（支持 zsh / bash / fish 三种）：

| `$SHELL` | 配置文件 | PATH 语法 | fnm env |
|---|---|---|---|
| zsh | `~/.zshrc` | `export PATH="$HOME/.bun/bin:$PATH"` | `eval "$(fnm env --shell zsh)"` |
| bash | `~/.bashrc` | 同上 | `eval "$(fnm env --shell bash)"` |
| fish | `~/.config/fish/config.fish` | `set -gx PATH $HOME/.bun/bin $PATH` | `fnm env --shell fish \| source` |

- rcfile 不存在则创建；fish 的 `~/.config/fish/` 不存在则 `mkdir -p`。
- 两个 shell 都装了（罕见）→ 都写。
- **不清理** `~/.bun`、`~/.nrm`、`~/.npm` 等运行时数据目录——新旧安装方式共用，清了毁用户已有全局包/配置。
- nushell / elvish：out of scope。

## Open Questions

- （已全部决议，prd 待用户 review）

## Notes

- **终极原则**：彻底迁移，不留备份，不留旧物。所有"保留作回滚""留备份"的设计一律否决。失败恢复路径统一为"从公网 registry(npmmirror)重装"，不依赖本地旧架构。
- 子命令"独立不耦合"是用户目标，但工具间存在真实运行时依赖（corepack 需 node）。子命令独立性体现为"各自可重入、各自探测前置"，前置缺失时给出明确提示而非静默失败。
- 运行时数据目录（`~/.bun`/`~/.nrm`/`~/.npm`）不属于"旧架构"，新旧安装方式共用，一律不清。
