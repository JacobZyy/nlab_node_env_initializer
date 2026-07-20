# Implementation Plan

## 1. `zz` executor

- [x] 将 `ProjectSnapshot` 与 Vite+ 路径拆开。
- [x] fresh 探测并验证 Vite+/nvm/fnm executor；实现唯一自动、多项选择、无项 pre-mutation failure。
- [x] 将 approval/install/frozen 命令按 Vite+ 与 direct pnpm 分流。
- [x] 更新 preview/final wording 与 fake-runner tests。

## 2. 保守 shell hook

- [x] 在 `shell.rs` 实现 manager managed block、旧 marker 收敛、三 shell transform 与 source hint。
- [x] 在 `conservative.rs` 先 plan 后 apply，复用原子 HOME 写入。
- [x] 在 `app.rs` 首次 preview 声明 hook，并于最终结果仅报告实际变化的 source 命令。
- [x] 确保 aggressive cleanup 移除新 block。

## 3. 文档与规范

- [x] 修正 README、首页、安装、项目契约等 Vite+ 强绑定文案。
- [x] 同步 backend directory/network/logging/quality 契约。

## 4. 验证

- [x] `cargo fmt --check`。
- [x] `cargo clippy --all-targets --all-features -- -D warnings`。
- [x] `cargo test --all-targets --all-features`。
- [x] `cargo build --release`。
- [x] `corepack pnpm@10.12.4 test`。
- [x] `corepack pnpm@10.12.4 check`。
- [x] `git diff --check` 与 requirement-by-requirement audit。

## 5. 完成

- [x] `trellis-check` 全量审查并修正。
- [x] 更新 Trellis spec。
- [ ] 分批 commit；归档 task、记录 journal；push 当前分支。

## Risk / Rollback

- 高风险文件：`quick_migrate.rs`、`shell.rs`、`conservative.rs`、`app.rs`。
- declaration failure 仍用既有窄回滚；package-manager 与全局 pair mutation 不宣称回滚。
- shell 每文件原子写且受 concurrent guard；多文件中途失败时已完成项保留并明确报错。
