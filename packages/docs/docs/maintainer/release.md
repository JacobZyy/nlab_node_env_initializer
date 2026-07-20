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
release/<Cargo version>/
```

每个平台必须同时有 `tar.gz` 与 `.sha256`。

## 2. Node-only FE build

```sh
corepack pnpm@10.12.4 build
```

此步通过根 `vite.config.ts` 调度文档构建与汇装，只读取已存在 release 以校验 checksum、列出 installer 可用平台。VitePress 以 `/node_cli_initializer/` 为部署 base；HTML、路由、`hashmap.json` 与一份 `install.sh` 写入 `dist/webserver`；JS/CSS/font/image/media canonical 集与另一份 installer 写入 `dist/static`，并镜像到 `dist` 根。页面 asset URL 固定索引到 `https://s1.zhuanstatic.com/u/node_cli_initializer/**`，没有额外 `/static`；不会执行 Cargo，亦不复制 archive 到 `dist`。

installer 默认从 `https://gitlab.zhuanspirit.com/zz-n-lab/nlab_node_env_initializer/-/raw/master/release/<version>` 下载；GitLab 仓库须允许目标用户读取 raw 文件。

正式发布前应聚合四个平台：`darwin-arm64`、`darwin-x86_64`、`linux-arm64`、`linux-x86_64`。缺失平台不会被伪造；installer 会提前说明该 release 未提供当前平台。

## 本机 HTTPS 验证

本地 server 以 `dist/webserver` 为页面根，并映射 `/node_cli_initializer`、CDN 根目录、兼容 `/static` 与根 `release`：

```sh
corepack pnpm@10.12.4 build
./packages/docs/scripts/serve-release.sh 8443
```

另开终端：

```sh
curl --cacert .local-release/localhost.crt \
  https://localhost:8443/node_cli_initializer/install.sh | \
  NLAB_INSTALL_CA_CERT="$PWD/.local-release/localhost.crt" \
  NLAB_RELEASE_BASE_URL=https://localhost:8443/release \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh

curl --cacert .local-release/localhost.crt \
  https://localhost:8443/install.sh | \
  NLAB_INSTALL_CA_CERT="$PWD/.local-release/localhost.crt" \
  NLAB_RELEASE_BASE_URL=https://localhost:8443/release \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```
