# nlab-node-env-init

统一初始化 macOS/Linux 的 Node 与 pnpm 工具链。CLI 只提供一个根命令，不再提供 `bun`、`fnm`、`corepack`、`nrm`、`all` 等子命令。

## 两种模式

- `conservative`：保留并复用现有 nvm/fnm；没有 manager 时安装 fnm；只补齐固定五组 Node/pnpm；保留有效 default。
- `aggressive`：盘点 nvm/fnm/Bun globals 后迁移到锁定的 proto；统一安装五组基线与解析出的 Node Current；global CLI 固定到独立 Current runtime。

固定基线：

| Node | pnpm |
|---|---|
| 14.21.3 | 7.4.1 |
| 16.19.0 | 7.4.1 |
| 20.11.0 | 9.7.0 |
| 22.21.0 | 10.12.4 |
| 24.15.0 | 10.12.4 |

Node 14/16 仅用于匹配 legacy 服务器，不代表安全版本推荐。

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
  --global-provider proto \
  --keep-old-env \
  --yes
```

删除旧 nvm/fnm 目录必须显式使用 `--cleanup-old-env`；`--yes` 不授权删除。`--cleanup-old-env` 与 `--keep-old-env` 互斥。

网络失败时可只为本次 session 提供代理，不会写入 shell 配置：

```bash
nlab-node-env-init --proxy 'HTTP_PROXY=http://127.0.0.1:7890;HTTPS_PROXY=http://127.0.0.1:7890'
```

## 安全与网络

- 根流程首先检测 zz registry、npmmirror Node mirror、GitHub 与 nodejs.org。
- proxy parser 只接受 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写形式；不执行 shell。
- required asset 未通过完整下载、checksum/integrity 或真实 consumer staging 时，不开始 backup、Corepack、manager、shell 等 mutation。
- Node archive 使用 npmmirror + `SHASUMS256.txt`；proto/fnm 使用官方 release digest；package 使用 zz registry staged install。
- 所有 shell/proto 配置在 mutation 前备份；失败逆序恢复。并发用户修改时拒绝覆盖。

## 开发与验证

```bash
pnpm typecheck
pnpm lint:fix
pnpm test:run
pnpm build
node dist/index.mjs --help
node dist/index.mjs --version
```

构建产物是 Node 22+ ESM 单 bundle：`dist/index.mjs`。
