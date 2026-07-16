# Implement：FE monorepo 与 Rust 发布流水线

## 1. Workspace

- [x] 新增根 `package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`turbo.json`、`.node-version`、`.npmrc`。
- [x] 固定 pnpm `10.12.4`、Node `24.15.0`、Turbo `2.10.5`、Vite+ `0.2.4`、VitePress `1.6.4`。
- [x] 建 `apps/docs` 与 `packages/cli-release`，确保默认 Node build 不触发 Cargo。

## 2. Documentation

- [x] 建 VitePress 配置、主题样式、首页与安装/模式/安全/开发发布文档。
- [x] 配置 JS/CSS/font/img/media 输出分类及 local search/clean URL。
- [x] 以 Turbo 调度、`vp exec vitepress` 执行 dev/build。

## 3. Release and dist

- [x] 重写 `scripts/package-release.sh`，只生成版本化 archive/checksum staging。
- [x] 参数化 `release/install.sh.in` 的 version/base URL/available platforms。
- [x] 实现 `scripts/assemble-dist.mjs` 与 `verify-dist.mjs`；复制 docs、release assets、webserver。
- [x] 实现 Node stdlib static server；更新本地 HTTPS server 目标为 `dist/static`。
- [x] 为当前宿主生成一个真实 staging artifact，使 Node-only build 可完整验收。

## 4. Tests and cleanup

- [x] 加 Node unit tests，覆盖 release 与 web path 非平凡逻辑。
- [x] 删除 `tests/` 下浏览器导出 HTML 副本；保留 manual E2E source。
- [x] 更新 README、AGENTS、backend/frontend Trellis specs。

## 5. Gates

- [x] `corepack pnpm@10.12.4 install --frozen-lockfile`
- [x] `corepack pnpm@10.12.4 test`
- [x] `corepack pnpm@10.12.4 build`
- [x] `corepack pnpm@10.12.4 check`
- [x] `cargo fmt --check`
- [x] `cargo clippy --all-targets --all-features -- -D warnings`
- [x] `cargo test --all-targets --all-features`
- [x] `cargo build --release`
- [x] binary `--help` / `--version`
- [x] `sh -n` all release shell scripts
- [x] `git diff --check`
- [x] 审计 `dist` 结构、installer substitutions 与 archive SHA-256

## Rollback points

- Workspace/文档失败：删除新增 Node files，不碰 Rust source。
- Release staging 失败：删除对应 version output 后重跑，不手改 checksum。
- Dist 汇装失败：`dist` 为 generated output，可整体删除重建。
