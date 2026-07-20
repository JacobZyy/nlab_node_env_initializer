# 构建与发布

Rust artifact 与 FE build 分行；无 Rust 之 FE server 不得混跑。

## 1. 准备 Rust artifact

pre-commit 自动打当前平台。手工补包：

```sh
corepack pnpm@10.12.4 release:cli
corepack pnpm@10.12.4 release:cli -- darwin-x86_64
```

产物入 `release/<Cargo version>/`；每平台须同具 `tar.gz`、`.sha256`。

正式发布应聚四平台：`darwin-arm64`、`darwin-x86_64`、`linux-arm64`、`linux-x86_64`。缺者不伪造；installer 会明报当前 release 未供该平台。

## 2. Node-only FE build

```sh
corepack pnpm@10.12.4 build
```

只读既有 release，并验 checksum、渲染 installer 平台清单；不跑 Cargo、不把 archive 复制进 `dist`。

```text
dist/
├── webserver/  # HTML、路由、hashmap.json、img/terminal.svg、install.sh
└── static/     # JS、CSS、font、image、media、install.sh
```

VitePress base 为 `/node_cli_initializer/`；页面 assets 皆索引 `https://s1.zhuanstatic.com/u/node_cli_initializer/static/**`。两份 installer 同字节。

installer 默认取 `https://gitlab.zhuanspirit.com/zz-n-lab/nlab_node_env_initializer/-/raw/master/release/<version>`；GitLab raw 须对目标用户可读。

## 3. 本机 HTTPS 验证

```sh
corepack pnpm@10.12.4 build
./packages/docs/scripts/serve-release.sh 8443
```

另启终端，验 canonical webserver 入口：

```sh
curl --cacert .local-release/localhost.crt \
  https://localhost:8443/node_cli_initializer/install.sh | \
  NLAB_INSTALL_CA_CERT="$PWD/.local-release/localhost.crt" \
  NLAB_RELEASE_BASE_URL=https://localhost:8443/release \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```
