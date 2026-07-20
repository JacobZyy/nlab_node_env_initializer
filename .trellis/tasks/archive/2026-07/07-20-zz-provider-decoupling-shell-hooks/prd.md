# zz 解耦与保守模式自动切换

## Goal

使项目固化入口 `nlab-node-env-init zz` 同时适用于激进 Vite+ 与保守 nvm/fnm 环境；保守初始化后，新开的 zsh、Fish、bash 能按项目 `.nvmrc` 自动切换 Node，并在本次 shell 配置变更后得到准确的 `source` 提示。

## Background

- 现有 `quick_migrate.rs` 在读取项目事实时即硬检 `$VP_HOME/bin/vp`，其后所有 install/approval/frozen verify 亦固定走 Vite+；故纯保守环境无法执行 `zz`。
- 现有保守流程会经所选 nvm/fnm 安装五组 exact Node/pnpm pair，却未写自动切换 hook。早期 TypeScript 方案曾有 fnm `--use-on-cd` 与 nvm hook，Rust cutover 未承接此能力。
- 项目声明与机器 provider 本为两层：`.nvmrc`、`.node-version`、`packageManager` 不应携带 Vite+ 私有状态；本地依赖动作只需一个能提供所选 exact pair 的执行器。

## Requirements

### R1. `zz` 项目声明与执行器解耦

- `ProjectSnapshot` 只读取当前项目的三个固定目标，不持有或预检 Vite+。
- 选择 Node/pnpm 后、首次 mutation 前，fresh 探测可用执行器：canonical Vite+、nvm、fnm。
- Vite+ 候选须可执行且 `vp --version` 成功；nvm/fnm 候选须在无项目声明的短命目录中直接读回所选 exact Node 与 pnpm。
- 唯一候选自动采用；多个候选交互选择；无候选则在项目 mutation 前失败，并提示先运行机器初始化或补齐所选 pair。
- 不持久记录“此前选择的模式”，不从 shell 顶层 ambient `node`/`pnpm` 猜执行器。

### R2. provider-specific 依赖动作

- Vite+ 保留现有 `vp install`、`vp pm approve-builds`、`vp install --frozen-lockfile` 行为。
- nvm/fnm 必须经现有 exact manager adapter，在所选 Node 下执行 direct pnpm：`pnpm install`、`pnpm approve-builds`、`pnpm install --frozen-lockfile`。
- pnpm 10.1+ 的 strict-build、逐项 approval 与 frozen verify 契约不变；pnpm 7/9 仍无 approval 步骤。
- 执行器 probe、项目命令均经统一 `Runner`；继承 proxy 与 npm registry overlay，不拼 shell 字符串。
- custom pair 若未由 nvm/fnm 提供，且无可用 Vite+，不擅自安装全局工具；mutation 前失败。

### R3. 保守模式 shell 自动切换

- 保守模式在 pair 全部安装成功后，为已安装/当前的 zsh、Fish、bash 写一个 manager managed block；切换 manager 时替换该 block，不叠加旧 block。
- fnm 使用其原生 `fnm env --use-on-cd --shell <shell>`，由 fnm 读取 `.nvmrc`/`.node-version`。
- nvm 的 zsh/bash hook 在进入目录及 shell 初始加载时调用 `nvm use --silent`；nvm 根使用实际检测值。
- nvm 的 Fish hook向上查找 `.nvmrc`：若 Fish 中已有 `nvm` function 则调用；否则仅切至该 nvm root 内已安装 exact runtime 的 `bin`，不下载、不执行外部脚本。
- managed transform 幂等，保留用户无关内容；真实写入继续使用 HOME 边界、symlink guard、并发内容 guard、权限保留及原子替换。
- aggressive cleanup 能识别并移除此 managed block，避免删除 nvm/fnm 后遗留失效 hook。

### R4. shell 生效提示

- 仅当本次确有 shell 文件变化时，最终结果按 shell/path 列出 `source <file>`。
- 不在子进程内自动 `source`，因其不能改变父 shell；未变化时不输出无效提示。
- 初次计划预览须声明将配置所选 manager 的自动切换 hook。

### R5. 文档与兼容

- README、首页、快速开始、项目契约及相关 backend spec 不再声称 `zz` 必须先选激进模式。
- 文档说明 `zz` fresh 选择可用执行器；服务端通用命令改为 `pnpm install --frozen-lockfile`，Vite+ 仅为可选执行器之一。
- 保留 CLI 入口、交互、exact version、文件 mutation、approval、安全、退出码与 dist 契约。
- 不改 manual/Docker E2E；用户自行执行。

## Acceptance Criteria

- [x] AC-01：无 Vite+、仅有已备妥 exact pair 的 nvm 时，`zz` 成功写三个项目声明并经 `nvm exec` 完成 direct pnpm 流程。
- [x] AC-02：无 Vite+、仅有已备妥 exact pair 的 fnm 时，`zz` 成功写三个项目声明并经 `fnm exec --using` 完成 direct pnpm 流程。
- [x] AC-03：Vite+ 路径继续通过；多执行器可选；无可用 exact pair 时项目零 mutation。
- [x] AC-04：pnpm 7/9 与 10.1+ 的 provider-specific argv、cwd、env、顺序及 failure stop 均有 fake-runner 单测。
- [x] AC-05：nvm/fnm 的 zsh、Fish、bash managed block 正确、幂等、可互换；Fish 不产生孤立 `end`；aggressive cleanup 可删。
- [x] AC-06：保守流程只在 shell 文件实际改变后报告对应 `source` 命令；首次 preview 提及 hook。
- [x] AC-07：相关 Rust 单测、binary test、Node test/check、fmt、clippy、Cargo 全测及 release build 通过。
- [ ] AC-08：文档与 backend spec 同实现一致；Trellis task 归档，改动分批 commit 并 push 当前分支。

## Out of Scope

- 不新增业务 flags、持久 mode 文件、npm launcher 或后台 daemon。
- 不让 `zz` 在保守环境安装 custom Node/pnpm；由根初始化或用户先行准备。
- 不自动执行父 shell 的 `source`，不执行真实 manual/Docker E2E。

## Notes

- 用户已批准建 task、全部产品与 Trellis 决策、实施、commit 与 push；无需额外 review 等待。
- 根目录未跟踪 `toolchain-intro.html` 属用户文件，不读写、不提交。
