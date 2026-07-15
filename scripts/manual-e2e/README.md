# Manual E2E presets

每条 setup 命令都是一键重建器：快照当前 HOME 工具链、清理 Vite+/fnm/nvm/nrm/Bun、安装目标场景、写入目标 shell 初始化块、打印清单，并切换到目标 shell。legacy `.proto` 不删除；aggressive preset 会覆盖 `.prototools` 并叠加可用 Node 20 fixture，原配置已进入 snapshot。控制流程只用 Bash，不依赖现存 Node/Bun。

## 场景

| 场景                  | 初始 manager | 全局包                     | 特殊覆盖                                                  |
| --------------------- | ------------ | -------------------------- | --------------------------------------------------------- |
| `bun-fnm-bun-globals` | fnm          | Bun: nrm/TypeScript/cowsay | 激进方案选择 Bun 迁移全局 CLI；预置 legacy proto/fixtures |
| `fnm-node-globals`    | fnm          | Node 20/24 分散，nrm 重复  | 激进去重；Corepack active；预置 legacy proto/fixtures     |
| `nvm-baseline`        | nvm，无 Bun  | Node 24: nrm               | 保守方案复用 nvm；补齐 zz/taobao，首次尽量选 zz；仅 Zsh   |
| `empty`               | 无           | 无                         | 保守方案首次安装锁定 fnm/nrm                              |

所有非空 manager 场景只安装 Node `20.11.0`、`24.15.0`，默认 `24.15.0`。Bun 场景锁定 `1.3.14`，fnm 锁定 `1.39.0`，nvm 锁定 `0.40.3`。下载的 Bun/fnm 归档会校验固定 SHA-256。

## 先做零修改前置检查

`--check`复用正式 setup 的命令、平台资产和 Rosetta 检查，但不快照、不删除、不下载、不写 HOME：

```bash
./scripts/manual-e2e/setup-fish.sh fnm-node-globals --check
./scripts/manual-e2e/setup-zsh.sh fnm-node-globals --check
```

macOS arm64 的 aggressive preset 需要 Rosetta 2，因为 Node 14.21.3 没有官方 `darwin-arm64`产物，Vite+ 会运行官方 `darwin-x64` Node 14。Node 16/20/22/24 仍使用 arm64。

下载不通时，setup 显式继承 7890：

```bash
NLAB_E2E_PROXY=http://127.0.0.1:7890 \
  ./scripts/manual-e2e/setup-zsh.sh fnm-node-globals --check
```

## 一键建立场景

```bash
./scripts/manual-e2e/setup-fish.sh --list
./scripts/manual-e2e/setup-fish.sh fnm-node-globals
./scripts/manual-e2e/setup-zsh.sh bun-fnm-bun-globals

NLAB_E2E_PROXY=http://127.0.0.1:7890 \
  ./scripts/manual-e2e/setup-zsh.sh fnm-node-globals
```

官方 nvm 依赖 POSIX shell 函数，不能在纯 Fish 中可靠改变父进程环境。`nvm-baseline` 因此只允许 `setup-zsh.sh`；Fish 使用 fnm 场景测试。脚本不会用额外插件伪造 nvm 支持。

setup 默认执行 `exec fish -l` 或 `exec zsh -l`。自动化调用可追加 `--no-shell`。

命令会删除并重建 `~/.bun`、`~/.fnm`/`~/.local/share/fnm`、`~/.nvm`、`~/.vite-plus` 和 `~/.nrmrc`；执行前自动保存 rcfile、全局包清单、Bun manifest、Vite+ config 与 legacy `.prototools`。`~/.proto` 不删除，但 aggressive preset 会写入 fixture。快照位于 `~/.local/state/nlab-node-env-init-manual-e2e/snapshots/`。

建立 Bun 场景后用 `bun run ./src/index.ts` 测源码入口。`nvm-baseline` 不含 Bun，先在重建前执行 `pnpm build`，随后用 `node ./dist/index.mjs` 测发布入口。

## Vite+ 真机 aggressive 流程

先在重建前构建。再建立 `fnm-node-globals`，从 `.nvmrc` fixture 执行 CLI，确保窄迁移也被覆盖：

```bash
pnpm build
./scripts/manual-e2e/setup-zsh.sh fnm-node-globals

cd ~/.local/state/nlab-node-env-init-manual-e2e/fixtures/nvmrc-migration
node /Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer/dist/index.mjs \
  --non-interactive \
  --mode aggressive \
  --global-provider vite-plus \
  --keep-old-env \
  --yes
```

下载不通时，在执行 setup 前导出 `NLAB_E2E_PROXY`，并把同一 proxy 传给产品 CLI：

```bash
export NLAB_E2E_PROXY=http://127.0.0.1:7890
export HTTP_PROXY="$NLAB_E2E_PROXY" HTTPS_PROXY="$NLAB_E2E_PROXY" ALL_PROXY="$NLAB_E2E_PROXY"
```

CLI 完成后启动新 shell，再运行只读验证器：

```bash
/Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer/scripts/manual-e2e/switch-zsh.sh
/Users/jacobzha/Documents/workspace/okr-zhuanzhuan/nlab_node_env_initializer/scripts/manual-e2e/verify-vite-plus.sh
```

验证器检查 `vp/node/pnpm/nrm` shim、五组 Node/pnpm、未声明 pnpm 时的 latest、Node 14 往返、`.nvmrc`迁移、legacy `.proto` 保留及 PATH 脱离；不会在 Node 14/16 下执行整套 `vp` 指令。

## 切换 Shell

```bash
./scripts/manual-e2e/switch-fish.sh
./scripts/manual-e2e/switch-zsh.sh
```

切换脚本启动对应 login shell，直接加载本机现有 `~/.config/fish/config.fish` 或 `~/.zshrc`。不修改配置、不读取场景状态、不执行环境验证；运行 `exit` 返回原 Shell。

## 覆盖边界

四套场景可覆盖激进/保守方案主要成功路径，但失败回滚仍由单测和故障注入负责。手工测试至少执行：

1. `bun-fnm-bun-globals` + 激进 + Bun provider。
2. `fnm-node-globals` + 激进 + Vite+ provider，并分别测试保留/删除旧 nvm/fnm 目录。
3. `fnm-node-globals` + 保守 + fnm。
4. `nvm-baseline` + 保守 + nvm。
5. `empty` + 保守，验证首次安装 fnm。
6. 使用对应 switch 脚本分别进入 Fish、Zsh，手动检查全局初始化。

脚本不删除独立 pnpm 或 npm/pnpm 通用缓存。Bun runtime 属于场景状态，会被重建；`nvm-baseline` 明确不安装 Bun。
