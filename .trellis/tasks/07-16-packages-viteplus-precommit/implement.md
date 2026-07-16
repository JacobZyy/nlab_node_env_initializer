# Implementation Plan

## 1. 目录与 workspace

- [x] 移动 Rust crate、tests、需求文档、local installer、manual E2E 至 `packages/cli`。
- [x] 移动 VitePress、release template/assembler/HTTPS scripts 至 `packages/docs`。
- [x] 将 `packages/cli-release/artifacts` 合并为 `packages/cli/artifacts`，删除旧空 package。
- [x] 建立根 Cargo workspace，更新 pnpm workspace 与 Turbo 路径。

## 2. Vite+ build

- [x] 新增根 `vite.config.ts` 与 `release` task。
- [x] 根 `package.json#build` 改为 `vp run release`。
- [x] 更新 release helper 的 Cargo/docs/artifact/template/dist 路径。
- [x] `dist/webserver` 仅建目录，不恢复用户删除的 server。

## 3. Git hook

- [x] 新增 `packages/cli/scripts/precommit.sh`。
- [x] 新增 tracked `.vite-hooks/pre-commit`，以 `vp staged` 转发到 `precommit-cli`，不执行 staged lint。
- [x] `prepare` 用 `vp config` 安装 shim；忽略 `.vite-hooks/_`。
- [x] 验证 hook 生成并暂存当前平台 archive/checksum。

## 4. 文档与验证

- [x] 更新 README、AGENTS 与 Trellis backend/frontend spec。
- [x] 运行 `cargo test --all-targets --all-features`。
- [x] 运行 `corepack pnpm@10.12.4 test`。
- [x] 运行 `corepack pnpm@10.12.4 build` 与 dist verifier。
- [x] 用无 Cargo PATH、强制禁用 Turbo cache 重跑 Node build。
- [x] 审计 Git index、artifact checksum、旧路径引用与工作树。

## Verification

- Rust：53 个模块单测与 2 个 binary-level 测试通过；fmt、clippy、release build 通过。
- Node：6 个 `node:test` 通过；Vite+ check、VitePress build、dist verifier 通过。
- 发布：无 Cargo PATH 且 `TURBO_FORCE=true` 时完整 build 通过。
- Hook：连续两次 `vp run precommit-cli` 及完整 `vp staged` 通过，当前 `darwin-arm64` archive checksum 稳定且校验成功。

## Risk Notes

- pre-commit 会使每次提交增加 Rust build 时间，乃用户明确要求。
- 单机只可靠构建当前平台；其他平台仍须对应 runner。
- 已有 `webserver/server.mjs` 删除不属本任务创建，不予恢复。
