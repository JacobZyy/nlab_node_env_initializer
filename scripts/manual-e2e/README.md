# Manual E2E presets

每条 setup 命令会快照当前 HOME 工具链，重建 Vite+/fnm/nvm/nrm/Bun 测试场景，写入目标 shell 初始化并切换 shell。legacy `.proto` 不删除、不读取内容；激进场景只确保目录存在并加入一段待保留的 shell 初始化，用于验证 Vite+ PATH 最终优先。

## 场景

| 场景                  | 初始 manager | 全局包                     | 重点                                            |
| --------------------- | ------------ | -------------------------- | ----------------------------------------------- |
| `bun-fnm-bun-globals` | fnm          | Bun: nrm/TypeScript/cowsay | 当前 Bun globals 迁移到 Vite+；Bun runtime 保留 |
| `fnm-node-globals`    | fnm          | Node 20/24 分散，nrm 重复  | Node 24 内置 Corepack 只启用 pnpm               |
| `nvm-baseline`        | nvm，无 Bun  | Node 24: nrm               | conservative 复用 nvm；仅 Zsh                   |
| `empty`               | 无           | 无                         | conservative 首次安装 fnm/nrm                   |

非空 manager 场景安装 Node `20.11.0`、`24.15.0`，默认 `24.15.0`。Bun、fnm、nvm 测试 fixture 使用脚本内声明的版本。

`fnm-node-globals` 直接使用 Node 24 自带的 Corepack，只执行 `corepack enable pnpm`；该命令同时创建 `pnpm` 与 `pnpx` shim。脚本不通过 npm 安装 Corepack，也不执行 `corepack install -g` 改写全局默认 pnpm；项目 pnpm 版本由 fixture 的 `packageManager` 或 `devEngines.packageManager` 声明选择。

## 零修改前置检查

```bash
./scripts/manual-e2e/setup-fish.sh fnm-node-globals --check
./scripts/manual-e2e/setup-zsh.sh fnm-node-globals --check
```

macOS arm64 激进场景需要 Rosetta 2，以运行 Node 14 x64 runtime。下载不通时：

```bash
NLAB_E2E_PROXY=http://127.0.0.1:7890 \
  ./scripts/manual-e2e/setup-zsh.sh fnm-node-globals --check
```

## 建立场景

```bash
./scripts/manual-e2e/setup-fish.sh --list
./scripts/manual-e2e/setup-fish.sh fnm-node-globals
./scripts/manual-e2e/setup-zsh.sh bun-fnm-bun-globals
```

官方 nvm 是 POSIX shell 函数，`nvm-baseline` 只允许 `setup-zsh.sh`。setup 默认执行 `exec fish -l` 或 `exec zsh -l`；自动化调用可追加 `--no-shell`。

命令会删除并重建 `~/.bun`、`~/.fnm`/`~/.local/share/fnm`、`~/.nvm`、`~/.vite-plus` 和 `~/.nrmrc`。执行前保存 rcfile、global 清单、Bun manifest 与 Vite+ config；不复制或解析 `.proto` 内容。快照位于 `~/.local/state/nlab-node-env-init-manual-e2e/snapshots/`。

## Vite+ 真机 aggressive 流程

先构建，再建立场景并从 `.nvmrc` fixture 执行：

```bash
pnpm build
./scripts/manual-e2e/setup-zsh.sh fnm-node-globals

cd ~/.local/state/nlab-node-env-init-manual-e2e/fixtures/nvmrc-migration
node /Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer/dist/index.mjs \
  --non-interactive \
  --mode aggressive \
  --cleanup-old-env \
  --yes
```

需要代理时，把同一 proxy 传给 setup 与产品 CLI。完成后进入新 shell，再运行只读验证器：

```bash
/Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer/scripts/manual-e2e/switch-zsh.sh
/Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer/scripts/manual-e2e/verify-vite-plus.sh
```

验证器检查 `vp/node/pnpm/nrm` shim、五组 Node/pnpm、default pnpm、Node 14 往返、`.nvmrc` 迁移、`.proto` 目录及 shell 初始化保留；不修改环境。

## 手工覆盖

至少检查：

1. `bun-fnm-bun-globals`：Bun globals 迁移，Bun runtime 保留。
2. `fnm-node-globals`：Vite+ 唯一 provider，fresh shell 后删除 fnm。
3. `fnm-node-globals`：conservative 复用 fnm。
4. `nvm-baseline`：conservative 复用 nvm。
5. `empty`：conservative 首次安装 fnm。
6. Fish/Zsh 中 `.proto` 初始化仍存在，但 `vp/node/pnpm/nrm` 均解析到 `$VP_HOME/bin`。

脚本不删除独立 pnpm 或 npm/pnpm 通用缓存。
