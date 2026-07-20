# Implementation Plan

1. 扩展 model：reference impact 与 stage report；调整 output。
2. 修 fnm multishell candidate 归一、去重、already-absent 幂等，并补单测。
3. 重写 PNPM_HOME entry 分类与精确 launcher 删除；区分 known preserved store 与 unknown，并补 TempDir 测试。
4. 将 reference scan 拆为 candidate collection 与 cleanup-impact classification；过滤 lock/cache/backup/process self，并补行为矩阵。
5. 在 aggressive app orchestration 捕获各阶段 `AppError`，构造完整 final stage ledger；保留 configure 条件回滚与 cleanup continuation。
6. 更新必要 backend spec，记录 reference 三态与 stage report 契约。
7. 运行：

```bash
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
sh -n install.sh release/install.sh.in scripts/package-release.sh scripts/serve-release.sh scripts/manual-e2e/*.sh
git diff --check
```

不运行真实 HOME/manual E2E。

8. 修复 Fish block 清理：按结构删除 header 命中的 legacy block，PNPM_HOME 后置清理携带 shell kind；补纯函数回归。
9. 为 manual E2E Fish rewrite/append 增加语法门禁、已知孤立残片窄修复与失败不覆盖测试。
10. Vite+ installer curl 增加有限 `--retry-all-errors`，fake Runner 断言参数，重跑质量门禁。
11. 增加只读 `collect-state.sh`、本地 `test-report.html` 与 README expected matrix；验证 shell syntax、HTML parse、localStorage/export JS 静态契约。
12. 后续按实机 false-success research 修 runtime-bound npm、BUN_INSTALL root、PNPM alias identity、reference filter 与 loader/block 收敛；补 residual gate 后再复跑 maximal。
13. 对齐 Vite+ v0.2.4 shell 条件：Fish 启动时仍保证 zsh `.zshenv`；复用 shell transform 去除上游/CLI 重复 loader，并补 TempDir 单测。
14. 调整 VitePress/assembler 产物：页面与 route 置 `dist/webserver`，build asset 置 `dist/static` 并索引固定 zhuanstatic CDN，`terminal.svg` 置 `dist/webserver/img`；以 `/node_cli_initializer/` 为部署 base，installer 同字节写入二者；CLI 制品迁至根 `release/<version>` 且不复制进 `dist`；同步 verify、Node integration 与本地 HTTPS server。
15. 修正公司 CDN 根映射：移除 URL 的额外 `/static`，post-transform VitePress page chunk runtime，镜像 `dist/static` category 至 `dist` 根；三份 installer 同字节，并以真实 `jacobzy` Chrome Network 验证 MIME 与 hydration。
