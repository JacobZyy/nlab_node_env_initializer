# 校验真机预置并跑通 Docker E2E

## Goal

把 Vite+ 替换后的 E2E 责任拆清：`scripts/manual-e2e/` 只为用户真机制造可重现的旧环境与项目 fixtures，真机执行由用户完成；`test/docker-e2e.sh` 默认执行真实 Vite+ aggressive 路径，由本任务实际运行至全绿。

## Confirmed Environment

- 当前机器为 macOS arm64，Docker client/server `29.6.1`，Docker Linux arch=`aarch64`。
- Fish、Zsh、Brew、curl、unzip、install、git、shasum 均可用。
- Rosetta 可用，`127.0.0.1:7890` 可连通。
- 当前 shell 已设置 lowercase proxy env，系统 HTTP/HTTPS/SOCKS proxy 均指向 `127.0.0.1:7890`。Docker 内不能直接使用主机 loopback proxy，需改写为 `host.docker.internal:7890`。

## Requirements

### Manual presets

- setup 脚本增加非破坏性 `--check`，复用正式 setup 的前置检查，不快照、不删除、不下载。
- macOS arm64 上，会进入 aggressive Vite+ 的 preset 必须在首个 mutation 前验证 Rosetta。
- `bun-fnm-bun-globals` 与 `fnm-node-globals` 必须创建确定的 legacy `.proto` sentinel/config/shell marker，并提供可盘点的 Node 20/npm runtime，不依赖用户原有 `.proto`。
- aggressive presets 必须生成 Node 14/16/20/22/24、未声明 pnpm latest 以及 `.nvmrc` 窄迁移 fixtures，位于 manual E2E state root，不污染 repo。
- 提供真机 Vite+ 校验脚本，只校验 `vp/node/pnpm/nrm` 路径、声明版本、latest、往返切换、macOS 架构与 legacy proto 保留；不执行低版本 Node 下全部 `vp` 命令。
- 显式支持 `NLAB_E2E_PROXY=http://127.0.0.1:7890`，使 setup 中 curl/npm/Bun/fnm/nvm/Corepack 继承代理。

### Docker E2E

- Docker 默认使用固定 `oven/bun:1.3.14-debian`，只读挂载本地 repo，由 Bun 直接执行 `/workspace/src/index.ts`；不得先 host build 或运行 `dist`/registry package。
- `./test/docker-e2e.sh` 默认必须运行真实 aggressive Vite+ E2E；不再以 `NLAB_E2E_AGGRESSIVE=1` 才启用。
- Docker daemon 不可用时必须失败，不得用本地 HOME fixture 冒充 Docker 通过。
- 容器代理必须接受 `NLAB_E2E_PROXY`；如为 `127.0.0.1`/`localhost`，改写为 `host.docker.internal`并注入 host gateway。
- 保留 fake conservative fixture：Bash/Zsh/Fish、重跑幂等、旧路由拒绝、network zero-mutation。
- 真实 aggressive fixture 必须验证 Vite+ shim、五组 matrix、`packageManager`、`devEngines.packageManager`、未声明 pnpm=latest、往返切换、nrm global bin、`.nvmrc` 窄迁移、legacy `.proto` 保留/PATH 脱离与第二次 aggressive 重跑。
- nrm 只硬校验 zz/taobao source 齐全；首次 best-effort 选择 zz，失败或最终 current 非 zz 均不阻断。
- 真实下载失败时，本任务使用 `NLAB_E2E_PROXY=http://127.0.0.1:7890` 重跑；不降级成 fake E2E。
- 可用显式 `NLAB_E2E_PUBLIC_REGISTRY_DIAGNOSTIC=1` 把 rcnpm hostname 桥到 public mirror 以排除产品 bug；此模式不得替代默认 zz 链路验收。

## Acceptance Criteria

- [x] `setup-fish.sh` / `setup-zsh.sh` 的 `--check` 在当前真机通过且零 mutation。
- [x] manual aggressive presets 可确定性制造 legacy proto 与全部切换 fixtures，README 给出用户真机命令。
- [x] manual verifier 有单测/fake-path 验证，但本任务不在用户真实 HOME 执行 setup/verify。
- [x] Docker 内 Bun 直接执行本地 `src/index.ts`，不依赖 host `pnpm build` 或 zz package 安装。
- [x] `test/docker-e2e.sh` 默认运行 fake conservative + real aggressive，Docker 缺失时非零退出。
- [x] 当前 Docker daemon 上实际全绿；因 Docker Desktop 不透传公司 VPN，执行时用临时 host split CONNECT bridge：rcnpm 直连已验证的 `10.40.100.8`，其余请求继续转发 `127.0.0.1:7890`。
- [x] `pnpm lint:fix`、`pnpm typecheck`、`pnpm test:run`（45 files / 283 tests）、`pnpm build`、`git diff --check` 通过，worktree 不混入无关 task 改动。

## Out of Scope

- 代替用户在真实 HOME 执行 manual E2E。
- 修改 Vite+、Node、pnpm 或内网 registry 上游行为。
- 把 Docker Linux E2E 当作 macOS arm64 Node 14 x64/Rosetta 的替代证明。
- 改动无关 `curl-bootstrap-standalone-entry` sibling task。
