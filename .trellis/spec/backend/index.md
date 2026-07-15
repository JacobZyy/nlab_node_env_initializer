# Rust CLI Core

本仓库是原生 Rust CLI，不是 npm package、Web 服务或多命令工具。

## Stack

- Rust 2024，MSRV 1.85。
- 唯一 binary：`nlab-node-env-init`。
- `cargo build --release` 产生交付 binary；release-site 仅托管 binary archive、SHA-256 与安装脚本。
- 单测使用真实 TempDir HOME 与 fake `Runner`；Docker/manual E2E 由用户执行。

## 规范

- [目录与依赖方向](./directory-structure.md)
- [网络、授权与 mutation 契约](./network-transaction.md)
- [错误与退出码](./error-handling.md)
- [终端输出](./logging-guidelines.md)
- [质量门禁](./quality-guidelines.md)
- [Database Guidelines](./database-guidelines.md)（不适用）
