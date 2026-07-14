# nlab-node-env-init

统一初始化 macOS/Linux 的 Node 与 pnpm 工具链。CLI 只提供一个根命令，不再提供 `bun`、`fnm`、`corepack`、`nrm`、`all` 等子命令。

## 两种模式

- `conservative`：保留并复用现有 nvm/fnm；没有 manager 时安装 fnm；只补齐固定五组 Node/pnpm；保留有效 default。
- `aggressive`：盘点 nvm/fnm/legacy proto/Bun globals 后迁移到锁定的 Vite+ 0.2.4；统一预热五组 Node/pnpm 与解析出的 Node Current；global CLI 固定到 Current Node runtime。

固定基线：

| Node | pnpm |
|---|---|
| 14.21.3 | 7.4.1 |
| 16.19.0 | 7.4.1 |
| 20.11.0 | 9.7.0 |
| 22.21.0 | 10.12.4 |
| 24.15.0 | 10.12.4 |

Node 14/16 仅用于匹配 legacy 服务器，不代表安全版本推荐。

Vite+ 按项目上下文独立解析 Node 与 pnpm：`.node-version` 决定 Node，`packageManager`/`devEngines.packageManager` 决定 pnpm；未声明 pnpm 时使用初始化时解析到的 latest。Node 14/16 只保证能够切入目标版本并切回高版本，不保证低版本 Node 下全部 `vp` 命令或第三方包兼容。

Node.js 官方未发布 Node 14 的预编译 `darwin-arm64` archive。初始化器会用同版本 Vite+ x64 CLI 在 Rosetta 下把 Node 14 x64 预装进同一 `VP_HOME`；Node 版本仍是 `14.21.3`，正式 `vp/node/pnpm` 入口仍是原生 arm64 Vite+ shim。

## 使用

交互模式：

```bash
nlab-node-env-init
```

非交互保守模式示例：

```bash
nlab-node-env-init \
  --non-interactive \
  --mode conservative \
  --manager fnm \
  --nrm-provider node \
  --yes
```

非交互激进模式必须明确 global provider 与旧环境处置：

```bash
nlab-node-env-init \
  --non-interactive \
  --mode aggressive \
  --global-provider vite-plus \
  --keep-old-env \
  --yes
```

删除旧 nvm/fnm 目录必须显式使用 `--cleanup-old-env`；`--yes` 不授权删除。已有 `.proto` 只会脱离 shell/PATH，目录始终保留并提示人工处理。`--cleanup-old-env` 与 `--keep-old-env` 互斥。

当前项目只有 `.nvmrc` 时，激进模式只把安全版本声明复制到 `.node-version`；已有 `.node-version` 不覆盖，也不会运行会改写前端工具链的完整 `vp migrate`。

网络失败时可只为本次 session 提供代理，不会写入 shell 配置：

```bash
nlab-node-env-init --proxy 'HTTP_PROXY=http://127.0.0.1:7890;HTTPS_PROXY=http://127.0.0.1:7890'
```

## 安全与网络

- 根流程首先检测 zz registry、npmmirror Node mirror、GitHub 与 nodejs.org。
- proxy parser 只接受 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写形式；不执行 shell。
- required asset 未通过完整下载、checksum/integrity 或真实 consumer staging 时，不开始 backup、Corepack、manager、shell 等 mutation。
- Node archive 使用 npmmirror + `SHASUMS256.txt`；fnm 与 Vite+ platform tgz 使用锁定 SHA-256；package 使用 zz registry staged install。
- Vite+ consumer 会在隔离 `VP_HOME` 完成 wrapper、matrix、latest pnpm 与 global package 验证；仅 curl 成功不放行。
- 所有 shell/Vite+ 文本配置在 mutation 前备份；失败逆序恢复。并发用户修改时拒绝覆盖。

## 开发与验证

```bash
pnpm typecheck
pnpm lint:fix
pnpm test:run
pnpm build
bash -n test/docker-e2e.sh
node dist/index.mjs --help
node dist/index.mjs --version
```

构建产物是 Node 22+ ESM 单 bundle：`dist/index.mjs`。
