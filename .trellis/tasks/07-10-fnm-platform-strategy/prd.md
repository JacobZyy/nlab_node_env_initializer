# fnm安装策略按平台分流+修复skip条件反转+shell加use-on-cd

## Goal

修复 fnm 安装链路在 macOS+Homebrew 环境下的多个缺陷，使安装/卸载/检测/shell 配置全链路正确工作。

## Background

fnm 官方 install 脚本（`https://fnm.vercel.app/install`）在 macOS 检测到 Homebrew 时，无视 `--install-dir` 参数，直接走 `brew install fnm`，二进制落到 `/opt/homebrew/bin/fnm`。当前 `installFnm` 的 `--install-dir ~/.fnm/bin` 策略在此环境下无效。

## Issues

### Issue 1: installFnm 安装策略需按平台分流

- **现状**: `installFnm` 一律 `curl ... | bash -s -- --install-dir ~/.fnm/bin --skip-shell`
- **macOS+brew 实际行为**: 脚本检测到 brew → `brew install fnm` → `/opt/homebrew/bin/fnm`，`--install-dir` 被覆盖
- **期望**:
  - macOS + Homebrew 可用 → 直接 `brew install fnm`，return `'brew'`
  - Linux / 无 brew → `curl ... | bash -s -- --force-no-brew --install-dir ~/.fnm/bin --skip-shell`，return `'binary'`

### Issue 2: fnmPreferred 逻辑错误

- **现状** (`fnm.ts:36-38`): `fnmPreferred` = 已有 fnm 的 method（如已装 via brew 则 preferred=brew）
- **问题**: preferred 永远等于当前 method → `needsReplace` 永远 false → 从不触发换装
- **期望**: preferred 由平台策略决定（macOS+brew → 'brew'，Linux → 'binary'），移除"碰巧已有什么就用什么"逻辑

### Issue 3: fnm.ts skip 条件反转

- **现状** (`fnm.ts:43`): `if (!ctx.force && !result.exists && !result.needsReplace)`
- **问题**: fnm 不存在时 `!result.exists=true` → skip（说"already installed"），fnm 存在时 → 进入安装流程
- **期望**: `if (!ctx.force && result.exists && !result.needsReplace)` — fnm 存在且不需换装时才 skip

### Issue 4: uninstallTool binary 方法用硬编码路径

- **现状** (`uninstall.ts:22`): `const binPath = TOOL_BIN_PATHS[tool]`
- **问题**: fnm 可能不在 `TOOL_BIN_PATHS.fnm`（~/.fnm/bin/fnm），而在 `~/.local/share/fnm/fnm` 等位置
- **期望**: 用 `which(tool)` 获取实际路径再删除

### Issue 5: shell 配置缺 --use-on-cd

- **现状** (`shell.ts:66-72`): fnm env snippet 无 `--use-on-cd`
- **期望**: zsh/bash/fish 三个 shell 的 fnm env 命令均加 `--use-on-cd`，进入含 `.nvmrc`/`.node-version` 的目录时自动切版本

## Requirements

- macOS + Homebrew 环境：`installFnm` 直接 `brew install fnm`
- Linux / 无 Homebrew：`installFnm` 用 `--force-no-brew` 走 GitHub 直接下载
- `installFnm` 返回值反映实际安装方法（`'brew'` 或 `'binary'`）
- `fnm.ts` 的 preferred 策略由 `installFnm` 的返回值/平台决定，不再"沿用已有 method"
- skip 条件修正为 `result.exists && !result.needsReplace`
- `uninstallTool` 的 binary case 用 `which()` 获取路径
- shell snippet 加 `--use-on-cd`
- 单测覆盖新增的平台分流逻辑

## Acceptance Criteria

- [ ] macOS+brew 环境 `installFnm` 走 `brew install fnm`，不再 curl 脚本
- [ ] Linux 环境 `installFnm` 走 `--force-no-brew` + `--install-dir`
- [ ] `fnm.ts` skip 条件正确：fnm 存在+不需换装 → skip；fnm 不存在 → 安装
- [ ] `fnmPreferred` 不再"沿用已有 method"
- [ ] `uninstallTool` binary case 用 `which()` 动态获取路径
- [ ] shell snippet（zsh/bash/fish）均含 `--use-on-cd`
- [ ] `pnpm typecheck` / `pnpm lint:fix` / `pnpm test:run` 全绿
- [ ] 新增/更新单测覆盖以上改动

## Test Plan

### installFnm 平台分流

| 用例 | 环境 | 期望行为 |
|------|------|---------|
| macOS + brew 可用 | `process.platform=darwin`, brew 在 PATH | `brew install fnm`, return `'brew'` |
| macOS 无 brew | `process.platform=darwin`, brew 不在 PATH | curl `--force-no-brew`, return `'binary'` |
| Linux | `process.platform=linux` | curl `--force-no-brew`, return `'binary'` |

需 mock `run()` 和平台检测，不实际执行 brew/curl。

### skip 条件

| 用例 | fnm 状态 | force | 期望 |
|------|---------|-------|------|
| fnm 不存在 | exists=false | false | 安装 |
| fnm 存在+不需换装 | exists=true, needsReplace=false | false | skip |
| fnm 存在+需换装 | exists=true, needsReplace=true | false | 换装流程 |
| fnm 存在+force | exists=true, needsReplace=false | true | 强制重装 |

### shell snippet

| 用例 | 期望输出 |
|------|---------|
| fnm + zsh | `eval "$(fnm env --use-on-cd --shell zsh)"` |
| fnm + bash | `eval "$(fnm env --use-on-cd --shell bash)"` |
| fnm + fish | `fnm env --use-on-cd --shell fish | source` |
| bun（不变） | `export PATH="$HOME/.bun/bin:$PATH"` |

## Notes

- fnm 脚本 `--force-no-brew` 参数源码确认：`install.sh` 中 `--force-install | --force-no-brew` → `FORCE_INSTALL="true"` + `USE_HOMEBREW="false"`
- `--use-on-cd` 是 fnm 的 `env` 子命令 flag，不是 install 脚本的 flag
- detect.ts 的 `inferMethodFromPath` 对 `/.fnm/` 路径返回 `'binary'`，对 `/opt/homebrew/` 返回 `'brew'` — 无需改动
