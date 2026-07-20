# 本地开发

## 环境

```text
Node 24.15.0
pnpm 10.12.4
Turbo 2.10.5
Vite+ 0.2.4
VitePress 1.6.4
Rust >= 1.85
```

```sh
corepack pnpm@10.12.4 install --frozen-lockfile
```

## 文档

```sh
corepack pnpm@10.12.4 dev
corepack pnpm@10.12.4 build
```

Turbo 调度；workspace 经 `vp exec` 启 VitePress。根 build 只组 `dist/webserver` 与 `dist/static`，不跑 Cargo、不复制 release archive。

## Rust CLI

```sh
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
```

本地装当前源码：

```sh
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./packages/cli/install.sh
```

pre-commit 仅打当前平台 CLI，并暂存 `release/<version>` 中 archive/checksum。发布细节见[构建与发布](/maintainer/release)。
