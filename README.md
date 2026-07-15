# nlab-node-env-init

统一初始化 macOS/Linux 的 Node 与 pnpm 工具链。CLI 只有一个根命令，不提供 `bun`、`fnm`、`corepack`、`nrm`、`all` 等子命令。

## 两种模式

- `conservative`：复用现有 nvm/fnm；没有 manager 时安装 fnm；补齐固定五组 Node/pnpm；保留有效 default。
- `aggressive`：完整切换到 Vite+。Vite+ 版本、default Node、default pnpm 与 nrm 均采用上游默认，不指定版本或 `latest`/`lts` alias；installer npm registry 使用 taobao；目标矩阵仍使用下表精确版本。

| Node | pnpm |
|---|---|
| 14.21.3 | 7.4.1 |
| 16.19.0 | 7.4.1 |
| 20.11.0 | 9.7.0 |
| 22.21.0 | 10.12.4 |
| 24.15.0 | 10.12.4 |

Node 14/16 仅用于匹配 legacy 服务器，不代表安全版本推荐。macOS arm64 下，Node 14 使用与当前实际 Vite+ 版本一致的 x64 CLI，经 Rosetta 安装 x64 runtime；其他目标仍使用原生 arm64。

## 激进流程

```text
只读盘点与 Preview
  → 一次最终确认
  → 备份
  → 复用有效 Vite+，否则运行官方默认 installer
  → env setup --env-only，验证 default Node
  → vp install -g pnpm nrm，配置并验证 nrm
  → 安装并验证五组 Node/pnpm
  → 迁移当前 npm/Bun global CLI 到 Vite+
  → 切换 shell PATH
  → fresh shell 验证
  → 删除已授权的 .nvm/.fnm 与已迁移 Bun globals
```

global inventory 只读取当前活动 npm 与 PATH 中有效的 Bun globals，不遍历 nvm/fnm 历史 Node，也不读取 `.proto`。同名同版本合并；同名不同版本列为冲突并跳过。迁移保留观测到的 package 精确版本，但不传 `--node`。Bun runtime 与 `.bun` 保留。

`.proto` 完全在迁移与清理范围外：仅判断 `~/.proto` 是否存在并显示提示；不调用 proto，不遍历、读取、写入或删除目录内容。已有 proto shell 初始化也保留，Vite+ block 写在其后并通过 fresh shell 校验 PATH 优先级。

## 使用

交互模式：

```bash
nlab-node-env-init
```

非交互保守模式：

```bash
nlab-node-env-init \
  --non-interactive \
  --mode conservative \
  --manager fnm \
  --nrm-provider node \
  --yes
```

非交互激进模式：

```bash
nlab-node-env-init \
  --non-interactive \
  --mode aggressive \
  --cleanup-old-env \
  --yes
```

激进模式必须完成旧环境清理。交互模式的一次最终确认授权 Preview 中展示的精确删除范围；非交互模式必须显式提供 `--cleanup-old-env`。`--yes` 只跳过确认，不代选 mode，也不能单独授权 cleanup。

当前项目只有 `.nvmrc` 时，激进模式仅把安全的版本声明复制到 `.node-version`；已有 `.node-version` 不覆盖，也不运行完整 `vp migrate`。

网络失败时可只为本次 session 提供代理，不写入 shell：

```bash
nlab-node-env-init --proxy 'HTTP_PROXY=http://127.0.0.1:7890;HTTPS_PROXY=http://127.0.0.1:7890'
```

## 安全边界

- 先选模式并完成只读快照，再探测该模式所需网络：两模式检查 taobao registry/Node mirror；保守模式检查 GitHub，激进模式检查 Vite+ installer。
- proxy parser 只接受 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写形式，不执行 shell。
- conservative 继续在 mutation 前完成 required asset 下载、checksum/integrity 与真实 consumer staging。
- aggressive 由实际 Vite+ installer/shim 下载并验证资源，避免维护重复的固定 Vite+ 资产；旧 PATH 在 bootstrap、目标矩阵和 global CLI 全部验证前保持可用。
- 官方 Vite+ installer、pnpm、nrm、Corepack、target matrix 与 global CLI 的 package 下载全部显式使用 taobao（`https://registry.npmmirror.com/`）。此处只改变下载源；nrm 的 zz/taobao source 配置与 current 策略保持不变。
- shell、Vite+ authority、`.nrmrc` 与项目声明在修改前备份；并发修改时拒绝覆盖。
- `.nvm`、`.fnm` 仅在 fresh shell 验证后删除，路径必须仍通过 HOME allowlist 与 symlink 检查。cleanup 逐项执行；部分失败返回非零并报告结果。
- 旧 Corepack 不修改。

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
