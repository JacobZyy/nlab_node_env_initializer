# 安全边界

## 永不触碰

- `.proto`：不读、不检、不改、不删。
- Bun runtime。
- pnpm 通用 store/cache。
- generic Homebrew PATH。
- HOME 外路径之手工 recursive delete。

## 删除门禁

目标须同时满足：本阶段 fresh fact、位于真实 HOME、路径链无危险 symlink、canonical target 仍在 HOME、kind marker 成立。`~/.local/bin`、`~/.cargo/bin` 等共享目录，只删 exact child。

::: danger 清理不可回滚
provider uninstall 与 recursive delete 一经执行，不作恢复。
:::

## 文件写入

shell 文件以同目录 temp 原子替换，并保 mode。落盘前复比初读内容；若已被用户或进程改动，拒绝覆盖。

## Proxy 与日志

只承标准 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及其小写。日志脱敏 proxy credential、URL query、fragment；不把 proxy 写入 shell 或 npm 配置。

## 可恢复范围

shell 内容仅在仍能证明为本次所写时尝试恢复。既成之 Vite+、runtime、package 安装，不因后续 cleanup 失败而卸载。
