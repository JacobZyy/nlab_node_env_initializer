# 安全边界

## 永不触碰

- `.proto`：不读取、不检测、不修改、不删除。
- Bun runtime。
- pnpm 通用 store/cache。
- generic Homebrew PATH。
- HOME 外任意路径的手工递归删除。

## Recursive delete 门禁

目标必须同时满足：来自本阶段 fresh fact、位于真实 HOME 内、路径链无危险 symlink、canonical target 仍在 HOME、kind marker 成立。`~/.local/bin`、`~/.cargo/bin` 等共享目录只可删除精确 child。

## 文件修改

shell 文件采用同目录临时文件与原子替换，保留原 mode。写入前再次比较初读内容；若用户或其他进程已修改，拒绝覆盖。

## Proxy 与日志

只继承标准 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写形式。proxy credential、URL query 与 fragment 在日志中脱敏；不会把 proxy 写入 shell 或 npm 配置。

## 回滚范围

provider uninstall 与 recursive delete 不可回滚。可逆 shell 内容仅在仍能证明为本次写入时尝试恢复；已经完成的 Vite+/runtime/package 安装不会因后续 cleanup 失败而卸载。
