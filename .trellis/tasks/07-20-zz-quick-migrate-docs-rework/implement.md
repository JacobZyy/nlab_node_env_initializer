# Implementation Plan

## 1. 任务与契约

- [x] 自审 `prd.md` / `design.md`，写入 research，配置 implement/check context，运行 `task.py validate` 与 `task.py start`。
- [x] 更新 CLI/文档相关 Trellis spec 与 AGENTS 中被新 `zz` 入口替代的旧约束。

## 2. Rust CLI

- [x] 扩展 `Entry`、help、TTY dispatch 与 `Prompter::input`，保持根入口不变。
- [x] 新增 `quick_migrate` typed facts/plan/summary，复用固定版本矩阵。
- [x] 实现项目 preflight、exact semver 选择、preview/confirm。
- [x] 实现受限 atomic file/symlink mutation、并发 guard、窄恢复与幂等。
- [x] 实现 Vite+ probe/install、pnpm 10.1+ approve-builds、pnpm 10 `<10.1.0` pre-mutation rejection、frozen verify 的精确 Runner 顺序及 partial result。
- [x] 增加模块单测和 binary-level args/exit 测试。

## 3. 文档

- [x] 重写首页的 Why-first 叙事与双层 Quickstart。
- [x] 新增 `guide/why.md` 与 `guide/configuration.md`。
- [x] 扩展现有 `guide/install.md`，形成唯一快速开始入口。
- [x] 更新 VitePress nav/sidebar、README 与 CLI 使用说明；保持发布汇装不变。

## 4. 验证与 review

- [x] `cargo fmt --check`
- [x] `cargo clippy --all-targets --all-features -- -D warnings`
- [x] `cargo test --all-targets --all-features`
- [x] `cargo build --release`
- [x] `./target/release/nlab-node-env-init --help` 与 `--version`
- [x] `corepack pnpm@10.12.4 test`
- [x] `corepack pnpm@10.12.4 check`
- [x] `corepack pnpm@10.12.4 build`
- [x] `git diff --check`
- [x] Trellis check agent review；修复其发现后复跑受影响门禁。
- [x] 不运行 Docker/manual E2E；在交付中给用户验证命令。

## 5. 收尾

- [x] 检查 `git status`，排除用户未跟踪的 `toolchain-intro.html` 与无关文件。
- [x] 使用 `trellis-update-spec` 固化新入口与项目 migration 边界。
- [ ] 提交任务改动，记录 workspace session，使用 `trellis-finish-work` 完成并归档 task。

## Rollback Points

- CLI 入口改动与 `quick_migrate.rs` 独立，可在文档不变时单独回退。
- docs 页面不触碰 dist assembler，可独立回退内容与导航。
- 用户项目 mutation 在首次确认前为零；确认后只窄恢复仍可证明属于本次写入的三个声明，package manager 产物交由项目 Git 管理。
