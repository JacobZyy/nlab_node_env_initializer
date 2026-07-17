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
corepack pnpm@10.12.4 build
```

Turbo 负责任务调度；workspace script 经 `vp exec` 启动 VitePress。根 build 由 `vite.config.ts` 编排：页面与路由写入 `dist/webserver`，assets 写入 `dist/static`，installer 同字节写入二者；根 `release` archive 不复制。

## Rust CLI

```sh
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
```

Node build 不会隐式执行这些命令。安装 pnpm 依赖后，Vite+ 会安装仓库 pre-commit hook；提交时自动为当前平台打包 CLI，并将 archive/checksum 暂存到根 `release/<version>`。
