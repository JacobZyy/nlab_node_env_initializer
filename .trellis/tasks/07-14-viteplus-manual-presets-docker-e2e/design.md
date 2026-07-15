# Design

## 1. Manual preset boundary

`scripts/manual-e2e/` 仍是真机破坏性预置器，不自动执行产品 CLI。setup 只负责：快照原 HOME 状态、重建旧 manager/global 环境、创建 deterministic fixtures、写入旧 shell authority。

`--check` 调用与 setup 相同的 `check_scenario_prerequisites()`，在 `snapshot_environment()` 之前退出。这证明基础命令、平台资产分支与 Rosetta，不证明远端下载。

## 2. Deterministic real-machine fixtures

aggressive presets 新增：

- `$HOME/.proto/sentinel`、`.prototools`、`tools/node/20.11.0` 与 shell marker；Node 20 的 `bin`/`lib` 指向刚安装且已验证 npm global inventory 的 fnm runtime，避免制造不可盘点的空 proto 版本；
- `$STATE_ROOT/fixtures/node-{14,16,20,22,24}`；
- `$STATE_ROOT/fixtures/node-24-latest`；
- `$STATE_ROOT/fixtures/nvmrc-migration`。

Node/pnpm 版本仍从 `src/constants.ts#TOOLCHAIN_MATRIX` 的当前契约复制到 shell 常量；单测交叉校验，避免 preset 静默漂移。

`verify-vite-plus.sh` 从当前 shell 执行，不修改 rcfile。它验证 shim 绝对路径、fixture 版本、latest semver、往返、nrm、proto sentinel/marker；Darwin arm64 另校验 Node14=`x64`、Node16+=`arm64`。

## 3. Proxy contract

Host/manual：`NLAB_E2E_PROXY` 显式展开为 HTTP/HTTPS/ALL proxy 大小写环境变量，curl、npm、Bun、fnm/nvm/Corepack 自然继承。

Docker：

```text
http://127.0.0.1:7890
  -> http://host.docker.internal:7890
  -> docker run --add-host host.docker.internal:host-gateway
```

不把 proxy URL 打印到默认日志，避免未来含 credential 时泄露。

当前 macOS 的 Clash fake-IP 会把 rcnpm 映射为 `100.12.0.2`，且 Docker Desktop 不透传公司 VPN route。验收时允许使用不入库的 host split CONNECT bridge：rcnpm tunnel 连接已验证 origin，其他 tunnel 原样转发 `7890`；TLS 始终由原 client 与 origin 建立，不做 MITM，也不替代真实 zz registry。

## 4. Docker phases

默认 image 固定为 `oven/bun:1.3.14-debian`。本地 repo 只读挂载到 `/workspace`，两段容器均用 Bun 直接执行 `/workspace/src/index.ts`，依赖从同一只读 workspace 的 `node_modules` 解析。Docker E2E 不先执行 host build，也不消费 `dist` 或 registry package。

1. Docker fake conservative fixture：无网络、三 shell、重跑、usage-before-network、blocked zero-mutation。
2. Docker real aggressive fixture：安装 OS 前置、创建隔离 HOME/project/proto、执行 CLI、验证、修改 default 后重跑、再验证。

任一阶段失败直接非零退出。不保留自动 local fallback，不提供默认 skip aggressive。

`NLAB_E2E_PUBLIC_REGISTRY_DIAGNOSTIC=1` 仅用于内网不可达时继续跑 Vite+ consumer：容器内生成独立 CA/leaf 证书，并把 rcnpm hostname 反代到 public mirror。日志明确标记 diagnostic；默认路径不启用，验收仍要求真实 rcnpm。

## 5. Safety

- manual setup 本任务只运行 `--check`与单测，不调用真实 reset。
- Docker 只读挂载 repo 到 `/workspace`，HOME 固定在容器 `/tmp`；源码与 host `node_modules` 均不可被容器改写。
- 不挂载 Docker socket、主机 HOME、npm/pnpm 缓存或 SSH credentials。
- 网络下载仅在 Docker 隔离环境和 `/tmp` 资产校验中发生。
