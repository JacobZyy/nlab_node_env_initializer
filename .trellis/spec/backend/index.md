# Rust CLI Core

运行时是单一原生 Rust CLI，不是 npm package 或通用多命令工具；无参数执行机器初始化，唯一项目 workflow 为 exact `zz`。同仓 Node workspace 仅承载 VitePress 文档与静态 release 汇装。

## Stack

- Rust 2024，MSRV 1.85。
- 唯一 binary：`nlab-node-env-init`。
- 入口只包含无参数根流程、exact `zz`、help 与 version；其他位置参数、额外参数及业务 flags 拒绝。
- 根 Cargo workspace 的唯一 member 是 `packages/cli`；`cargo build --release` 产生 binary。
- 根 `release/<version>` 承接已提交的 archive/SHA-256；Node-only build 读取其平台列表并汇装 hosted installer 与 FE `dist`，不复制 archive。
- 单测使用真实 TempDir HOME 与 fake `Runner`；Docker/manual E2E 由用户执行。

## 规范

- [目录与依赖方向](./directory-structure.md)
- [网络、授权与 mutation 契约](./network-transaction.md)
- [错误与退出码](./error-handling.md)
- [终端输出](./logging-guidelines.md)
- [质量门禁](./quality-guidelines.md)
- [Database Guidelines](./database-guidelines.md)（不适用）
