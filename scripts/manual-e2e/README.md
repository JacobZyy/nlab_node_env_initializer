# Manual E2E presets

每条 setup 命令都是一键重建器：快照当前 HOME 工具链、清理 Vite+/fnm/nvm/nrm/Bun、安装目标场景、写入目标 shell 初始化块、打印清单，并切换到目标 shell。legacy `.proto` 只快照并保留。控制流程只用 Bash，不依赖现存 Node/Bun。

## 场景

| 场景                  | 初始 manager | 全局包                     | 特殊覆盖                                                   |
| --------------------- | ------------ | -------------------------- | ---------------------------------------------------------- |
| `bun-fnm-bun-globals` | fnm          | Bun: nrm/TypeScript/cowsay | 激进方案选择 Bun 迁移全局 CLI                              |
| `fnm-node-globals`    | fnm          | Node 20/24 分散，nrm 重复  | 激进去重；Node 24 Corepack active；已有 nrm current=taobao |
| `nvm-baseline`        | nvm，无 Bun  | Node 24: nrm               | 保守方案复用 nvm；nrm current=zz；仅 Zsh                   |
| `empty`               | 无           | 无                         | 保守方案首次安装锁定 fnm/nrm                               |

所有非空 manager 场景只安装 Node `20.11.0`、`24.15.0`，默认 `24.15.0`。Bun 场景锁定 `1.3.14`，fnm 锁定 `1.39.0`，nvm 锁定 `0.40.3`。下载的 Bun/fnm 归档会校验固定 SHA-256。

## 一键建立场景

```bash
./scripts/manual-e2e/setup-fish.sh --list
./scripts/manual-e2e/setup-fish.sh fnm-node-globals
./scripts/manual-e2e/setup-zsh.sh bun-fnm-bun-globals
```

官方 nvm 依赖 POSIX shell 函数，不能在纯 Fish 中可靠改变父进程环境。`nvm-baseline` 因此只允许 `setup-zsh.sh`；Fish 使用 fnm 场景测试。脚本不会用额外插件伪造 nvm 支持。

setup 默认执行 `exec fish -l` 或 `exec zsh -l`。自动化调用可追加 `--no-shell`。

命令会删除并重建 `~/.bun`、`~/.fnm`/`~/.local/share/fnm`、`~/.nvm`、`~/.vite-plus` 和 `~/.nrmrc`；执行前自动保存 rcfile、全局包清单、Bun manifest 与 Vite+ config。`~/.proto` 不删除。快照位于 `~/.local/state/nlab-node-env-init-manual-e2e/snapshots/`。

建立 Bun 场景后用 `bun run ./src/index.ts` 测源码入口。`nvm-baseline` 不含 Bun，先在重建前执行 `pnpm build`，随后用 `node ./dist/index.mjs` 测发布入口。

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
