# 修复 Bun fnm 手工 E2E 初始化中断

## Goal

修复 `bun-fnm-bun-globals` 场景在初始 `PATH` 没有 Node 时中断的问题，并用隔离回归证明 Fish、Zsh setup 脚本的全部合法场景能够完成；Bun global 配置失败时，已经安装成功的 fnm/Node 仍能被 fresh shell 识别。

## Background

- `scripts/manual-e2e/lib.sh:378-384` 用 Bun 安装 `nrm`，但当前把 `NRM_NODE` 留空。
- `scripts/manual-e2e/lib.sh:395-399` 直接执行 Bun global `nrm`；`nrm@1.3.1` 启动器是 `#!/usr/bin/env node`。
- `install_fnm()` 已安装默认 Node `24.15.0`，但 setup Bash 进程没有执行 `fnm env`，所以初始 `PATH` 无 Node 时 `nrm` 报 `env: node: No such file or directory`。
- `set -e` 使场景在 `write_shell_config()` 之前退出，导致新 Fish 同时找不到 `fnm` 和 `node`。
- 现有 `test/manual-e2e-scripts.test.ts` 覆盖语法、列表、`--check`、fixture 和 verifier，但没有执行 `bun-fnm-bun-globals` 完整 setup 编排。
- `fnm-node-globals` 当前通过默认 Node 执行其内置 `corepack`；脚本没有执行 `npm install -g corepack`。
- `corepack install -g pnpm@...` 虽不安装 Corepack 本身，但会改写无项目声明时使用的全局默认 pnpm；手工环境预置无需承担该职责。
- Node `24.15.0` 自带 Corepack `0.34.6` 实测只接受 `corepack enable pnpm`，该命令会同时生成 `pnpm`/`pnpx` shim；把 `pnpx` 当 manager 参数会直接失败。

## Requirements

### R1. Bun global 所有权不变

- `nrm` 继续安装并解析到 `$HOME/.bun/bin/nrm`。
- setup 配置 `nrm` 时，必须通过刚安装的 fnm 默认 Node 执行该 Bun-owned 启动器。
- 不把 `nrm` 改装到 npm global，不依赖调用 setup 前的 Node/PATH。

### R2. Shell 可用性切面

- Bun/fnm provider 安装成功后，必须在 Bun globals 配置前写入目标 shell 初始化。
- 后续 Bun global 安装或 nrm 配置失败时，setup 保持非零退出；不得吞掉错误。
- 失败后的 fresh 目标 shell仍须识别已经成功安装的 `fnm` 和默认 Node。
- provider 安装完成前的全量旧工具链 rollback 不在本任务范围。

### R3. 隔离回归

- 回归必须执行真实 `setup-fish.sh`、`setup-zsh.sh` 与 `prepare_scenario()` 编排，不能只 grep 脚本文本或只调用 `nrm_command()`。
- 测试初始 `PATH` 必须没有 Node。
- Bun/fnm 下载、checksum、解压和命令行为使用 fake assets/binaries；不得访问真实网络、真实 HOME、Homebrew 或用户缓存。
- 成功矩阵必须覆盖 Fish 的 `bun-fnm-bun-globals`、`fnm-node-globals`、`empty`，以及 Zsh 的上述三项和 `nvm-baseline`。
- Bun/fnm 成功路径必须验证 setup 退出 `0`、Bun-owned nrm 经 fnm 默认 Node 执行、fresh shell 可解析 `fnm`/`node`。
- `fnm-node-globals` 必须验证 Corepack 来自默认高版本 Node，fresh shell 可解析 `pnpm`/`pnpx`；测试若发现 npm global Corepack 或 Corepack global-default 安装必须失败。
- `nvm-baseline` 必须验证 fresh Zsh 自动启用 default Node；`empty` 必须验证 fresh shell 只有 Bun、没有 Node manager。
- Fish/Zsh 失败注入必须验证 setup 非零退出，但对应 fresh shell 仍可解析 `fnm`/`node`。

### R4. 兼容边界

- 不改变 scenario 名、flags、版本矩阵、Bun global 清单、nrm zz/taobao 规则或 `--no-shell` 语义。
- 不修改产品 CLI conservative/aggressive 流程。
- 不混入 sibling `07-14-curl-bootstrap-standalone-entry` 的未提交改动。

### R5. Corepack 来源

- fnm 管理的 Node `24.15.0` 直接使用发行包自带 Corepack。
- 禁止通过 npm global 安装或升级 Corepack。
- 只执行 Node-bundled Corepack 的 `corepack enable pnpm`；它会同时创建 `pnpm` 和 `pnpx` shim。
- 禁止执行 `corepack install -g`、`corepack prepare --activate` 或 `corepack use`；版本由项目 `packageManager`/`devEngines.packageManager` 声明选择，环境预置不改全局默认和当前项目。

## Acceptance Criteria

- [x] AC-01：初始 `PATH` 无 Node 时，Fish/Zsh 的 `bun-fnm-bun-globals --no-shell` 隔离回归均退出 `0`。
- [x] AC-02：回归记录 `fnm exec --using 24.15.0 $HOME/.bun/bin/nrm ...`，证明 runtime 来自 fnm、包所有权仍属于 Bun。
- [x] AC-03：成功后的 fresh Fish 与 fresh Zsh 均解析到 `$HOME/.fnm/bin/fnm` 和 fnm default Node `v24.15.0`。
- [x] AC-04：注入 Bun globals 失败时 setup 保持非零退出；fresh Fish/Zsh 仍解析 fnm 和 Node `v24.15.0`。
- [x] AC-05：Fish 三个合法场景、Zsh 四个合法场景全部执行真实 setup wrapper 编排并通过 fresh-shell 验证。
- [x] AC-06：`fnm-node-globals` 仅调用 Node `24.15.0` 自带 Corepack 执行 `enable pnpm`；无 npm global Corepack、`corepack install -g`、`prepare --activate` 或 `use`，fresh shell 可解析 `pnpm`/`pnpx`。
- [x] AC-07：`nvm-baseline` 的 fresh Zsh 自动加载 default Node；`empty` 的 fresh Fish/Zsh 只有 Bun。
- [x] AC-08：scoped manual test/lint、typecheck、build、dist smoke 与 `git diff --check` 通过；全库门禁已执行，非本任务存量失败单独记录。

## Validation

- `pnpm vitest run test/manual-e2e-scripts.test.ts`：19/19 passed。
- `pnpm exec eslint scripts/manual-e2e/README.md test/manual-e2e-scripts.test.ts`：passed。
- `pnpm typecheck`、`pnpm build`、dist `--help`/`--version`、`git diff --check`：passed。
- 排除既有 `test/local-reset.test.ts` 后，全库 Vitest：44 files / 303 tests passed。完整 `pnpm test:run` 仅该文件 1 项失败：期望 Vite+ package snapshot 含 `node: 26.5.0`，实际缺失；相关源文件与测试均未在本任务修改。
- 完整 `pnpm lint` 仍有未改文件的存量错误：`src/lib/migration/{dedupe,inventory}.ts`、`test/{docker-e2e-script,local-reset}.test.ts`。
- `test/docker-e2e.sh` 的隔离 fake bash/zsh/fish、rerun、旧入口拒绝与网络零修改通过；后续真实 aggressive 段在既有 Bun 镜像中因 `active Node has no exact version` 退出，发生于产品 CLI/proto baseline，不经过本任务 manual preset。

## Out of Scope

- 在用户真实 HOME 再次执行破坏性 setup。
- 使用真实网络下载 Bun、fnm 或 Node 做自动化回归。
- 为 provider 安装前的失败备份和恢复整个旧 Bun/fnm/nvm/Vite+ 目录。
- 修改无关产品业务逻辑或当前 curl bootstrap 规划。
