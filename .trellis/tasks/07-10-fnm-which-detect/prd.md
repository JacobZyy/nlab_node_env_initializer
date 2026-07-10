# fnm安装校验改用which检测替代硬编码路径

## Goal

消除 fnm 相关逻辑对硬编码路径（`TOOL_BIN_PATHS.fnm` / `FNM_BIN`）的依赖，改为基于 `which fnm` 动态定位二进制，提升校验健壮性与跨环境兼容性。

## Background

- `installFnm`（`src/lib/install.ts:30-43`）安装后用 `existsSync(TOOL_BIN_PATHS.fnm!)` 校验二进制存在
- `nvm.ts` 的 `executeMigration` 用 `FNM_BIN`（`~/.fnm/bin/fnm` 绝对路径）调用 fnm
- `detect.ts` 的 `which()` 已有 `which` 命令优先 + `TOOL_BIN_PATHS` fallback 的双策略
- 用户 fnm 可能位于 `/opt/homebrew/bin/fnm`（brew）等非硬编码路径，当前检测能覆盖但安装校验/migration 调用覆盖不了

## Requirements

- `installFnm` 安装后校验改为用 `which` / `run('fnm', ['--version'])` 验证可执行性，而非 `existsSync(硬编码路径)`
- `nvm.ts` 的 `executeMigration` 中 `FNM_BIN` 绝对路径调用改为动态获取 fnm 路径（通过 `which('fnm')`）
- 安装后 PATH 未刷新场景需处理（新装的 `~/.fnm/bin/fnm` 不在当前 PATH，`which` 可能返回旧 brew 版本或空）
- 保持向后兼容：已有 fnm（brew/cargo/任意路径）不触发误重装
- 单测覆盖新增的动态定位逻辑

## Acceptance Criteria

- [ ] `installFnm` 不再直接引用 `TOOL_BIN_PATHS.fnm` 做 `existsSync` 校验
- [ ] `executeMigration` 不再硬编码 `FNM_BIN`，改用 `which('fnm')` 动态获取
- [ ] fnm 位于 `/opt/homebrew/bin/fnm` 等非默认路径时，migration 流程正常工作
- [ ] `pnpm typecheck` / `pnpm lint:fix` / `pnpm test:run` 全绿
- [ ] 相关单测更新并通过

## Test Plan

### 现有测试文件影响

- `test/detect.test.ts` — 只测纯函数 `inferMethodFromPath`，不涉及 `which()`，无需改
- `test/nvm.test.ts` — 只测 `parseNpmLsJson` + `buildMigrationPlan`（纯函数），不涉及 `executeMigration` 的 `FNM_BIN`，无需改

### 新增测试

若抽取可测 helper（如 `resolveFnmBinary()` 封装 `which('fnm')` + fallback），在 `test/install.test.ts` 或 `test/detect.test.ts` 补充：

| 用例 | 输入 | 期望 |
|------|------|------|
| which 已找到 fnm（PATH 内） | `which fnm` 返回 `/opt/homebrew/bin/fnm` | 返回该路径 |
| which 未找到但 fallback 命中 | `which fnm` 失败，`TOOL_BIN_PATHS.fnm` 存在 | 返回 fallback 路径 |
| which + fallback 均未找到 | 无 fnm | 返回 null |
| executeMigration 解析 fnm 路径 | fnm 在任意位置 | 不再硬依赖 `FNM_BIN` 常量 |

### 不测的部分

- `installFnm` / `executeMigration` 的 shell-out 逻辑（curl/bash 调用）不新增 mock 测试，保持现有惯例（只测纯函数）

## Notes

- `which()` 已存在于 `detect.ts:13`，有 PATH + fallback 双策略，可直接复用
- 新装 fnm 后 PATH 未刷新是关键边界：当前进程 PATH 不含 `~/.fnm/bin`，需确保 `which` 的 fallback 或显式补 PATH 能覆盖
