# Implementation Plan

## Phase 1 — Manual preset audit

- [x] 抽取 `check_scenario_prerequisites`，setup 增加 `--check`零 mutation 路径。
- [x] 增加 `NLAB_E2E_PROXY` 环境展开与 macOS arm64 Rosetta preflight。
- [x] aggressive presets 写入 deterministic legacy proto shell/data fixture。
- [x] 生成 Vite+ Node/pnpm/latest/`.nvmrc` fixtures。
- [x] 增加真机 `verify-vite-plus.sh`与 README 命令。
- [x] 扩展 `test/manual-e2e-scripts.test.ts`，证明 preflight 零 mutation、fixture 契约和 verifier fake-path。

## Phase 2 — Docker E2E

- [x] 固定 Bun Docker image，只读挂载本地 repo，由 Bun 直接执行 `src/index.ts`，删除 host build/`dist` 入口。
- [x] 删除 Docker-unavailable local fallback；Docker 不可用必须失败。
- [x] real aggressive 改为默认必跑，删除 `NLAB_E2E_AGGRESSIVE` opt-in。
- [x] 新增 host loopback proxy → `host.docker.internal` 转换与 gateway。
- [x] real fixture 补齐 matrix/devEngines/latest/往返/nrm/`.nvmrc`/proto/重跑断言。

## Phase 3 — Execute and fix

- [x] `bash -n scripts/manual-e2e/*.sh test/docker-e2e.sh`。
- [x] 当前真机执行 Fish/Zsh preset `--check`，确认零 mutation。
- [x] 先直连运行 `./test/docker-e2e.sh`；若下载网络失败，改用 `NLAB_E2E_PROXY=http://127.0.0.1:7890 ./test/docker-e2e.sh`。
- [x] 通过显式 public-registry diagnostic 区分网络问题与产品 bug，并把 diagnostic 整体跑至全绿。
- [x] 恢复真实 rcnpm 可达后，以真实 zz 链路重跑整个 Docker E2E 至全绿。

## Phase 4 — Full verification

- [x] `pnpm lint:fix`
- [x] `pnpm typecheck`
- [x] `pnpm test:run`（45 files / 283 tests）
- [x] `pnpm build`
- [x] `./test/docker-e2e.sh` 实际全绿
- [x] `git diff --check`
- [x] 校验 worktree 仅包含本任务文件。

## Current network evidence

- fake conservative Docker fixture 已全绿。
- real aggressive diagnostic 已全绿：真实 Vite+ 0.2.4 consumer、首轮/重跑均 10/10，latest pnpm=11.13.0。
- diagnostic 过程中修复：空 proto runtime 导致 inventory 失败；`vp` shell function 被误判为非绝对路径；nrm 首次 zz 从硬门禁降为 best-effort；代理探针 connect/max timeout 调整为 5s/12s。
- 用户恢复全局代理后，host 到 rcnpm 真实地址 `10.40.100.8` 的 HTTPS 校验通过；Clash fake-IP `100.12.0.2` 与 Docker 直连仍在 TLS ClientHello 后 reset。
- 使用临时 host split CONNECT bridge 保持端到端 TLS：rcnpm 走 `10.40.100.8`，其余公网请求链到 `7890`；未启用 public-registry diagnostic。
- Bun 1.3.14 直接执行只读挂载的 `/workspace/src/index.ts`；fake conservative 全绿，真实 aggressive 首轮/重跑均 10/10，latest pnpm=`11.13.0`。
- 全量门禁已通过：45 test files / 283 tests；build 与 Node/Bun `--version` 均为 `2.0.2`。

## Rollback points

- manual preset 变更只修改 repo 脚本；本任务不运行破坏性 setup。
- Docker 容器使用 `--rm`；失败后不留容器 HOME。
- 不清理主机 Docker cache，不删除用户 package-manager cache。
