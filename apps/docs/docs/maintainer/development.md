# 本地开发

## 固定环境

```text
Node 24.15.0
pnpm 10.12.4
Turbo 2.10.5
Vite+ 0.2.4
VitePress 1.6.4
Rust >= 1.85
```

启用项目指定 pnpm，无须替换全局版本：

```sh
corepack pnpm@10.12.4 install
```

## 文档

```sh
corepack pnpm@10.12.4 dev
corepack pnpm@10.12.4 build:docs
```

Turbo 负责任务调度；workspace script 经 `vp exec` 启动 VitePress。

## Rust CLI

```sh
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
```

Node build 不会隐式执行这些命令；Rust release 必须显式准备。
