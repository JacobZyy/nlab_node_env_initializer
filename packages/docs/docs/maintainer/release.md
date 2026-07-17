# 构建与发布

发布分两条流水线，勿在无 Rust 的 FE server 上混为一条。

## 1. 准备 Rust artifact

日常 `git commit` 会由 Vite+ pre-commit hook 自动构建并暂存当前平台 artifact。若需手动补包，或准备其他平台，则在目标平台或相应 Rust runner 执行：

```sh
corepack pnpm@10.12.4 release:cli
```

也可显式指定平台 label：

```sh
corepack pnpm@10.12.4 release:cli -- darwin-x86_64
```

产物进入：

```text
packages/cli/artifacts/<Cargo version>/
```

每个平台必须同时有 `tar.gz` 与 `.sha256`。

## 2. Node-only FE build

```sh
NLAB_RELEASE_BASE_URL=https://<host>/nlab-node-env-init/releases \
  corepack pnpm@10.12.4 build
```

此步通过根 `vite.config.ts` 调度文档构建与汇装，只消费已存在 artifact。HTML 与路由入口写入 `dist`，JS/CSS/font/image/media 写入 `dist/static`，并生成空的公司保留目录 `dist/webserver`；不会执行 Cargo。

正式发布前应聚合四个平台：`darwin-arm64`、`darwin-x86_64`、`linux-arm64`、`linux-x86_64`。缺失平台不会被伪造；installer 会提前说明该 release 未提供当前平台。

## 本机 HTTPS 验证

默认 build 将 release base URL 设为 localhost：

```sh
corepack pnpm@10.12.4 build
./packages/docs/scripts/serve-release.sh 8443
```

另开终端：

```sh
curl --cacert .local-release/localhost.crt \
  https://localhost:8443/nlab-node-env-init/install.sh | \
  NLAB_INSTALL_CA_CERT="$PWD/.local-release/localhost.crt" \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```
