# nlab-node-env-init

原生 Rust CLI，用交互方式统一初始化 macOS/Linux 的 Node 与 pnpm 工具链。仓库同时包含 VitePress 文档站与静态发布汇装；Node 侧不提供 npm/npx/JavaScript launcher。

## 仓库结构

```text
packages/
├── cli/                    Rust CLI、单测与发布脚本
│   ├── scripts/
│   ├── src/
│   └── tests/
└── docs/                   VitePress 文档与 dist 汇装脚本
    ├── docs/
    ├── release/
    └── scripts/
Cargo.toml                  Rust workspace 入口
release/<version>/          已编译并提交的 CLI archive 与 SHA-256
vite.config.ts              Vite+ 根任务；编排文档构建与 dist 汇装
package.json                monorepo 开发、检查与发布入口
```

固定工具版本：Node 24.15.0、pnpm 10.12.4、Turbo 2.10.5、Vite+ 0.2.4、VitePress 1.6.4、Rust 1.85 或更高版本。

Turbo 只调度 `packages/docs`；根 `vite.config.ts` 由 Vite+ 依次执行文档构建与发布汇装。汇装脚本只读取根 `release` 中已提交的 Rust 产物以校验平台并渲染 installer，不复制 archive，因此公司 FE 构建服务器不需要 Rust。

## CLI

```bash
nlab-node-env-init
nlab-node-env-init --help
nlab-node-env-init --version
```

首版只接受根命令、`--help/-h`、`--version/-V`。模式、manager 与两次授权均在 TTY 内选择；未知参数和位置参数返回 exit code `2`。

### 保守模式

- 只复用已有 nvm/fnm。
- 安装固定矩阵：14.21.3/7.4.1、16.19.0/7.4.1、20.11.0/9.7.0、22.21.0/10.12.4、24.15.0/10.12.4。
- 任一 pair 失败即停止，不进入 cleanup。
- 安装成功后 fresh 盘点 pnpm provider，只清理归属明确且不在 retain set 的项目。

### 激进模式

- 安装或复用 Vite+，准备 default 工具链与固定 Node/pnpm 版本。
- 配置 nrm built-in `taobao` 与 `zz`，迁移所有可可靠重建的 global package。
- fresh 展示旧 manager、Homebrew、PNPM_HOME、Bun globals 与 references；第二次确认后才清理。
- `.proto`、Bun runtime、pnpm 通用 store/cache、generic Homebrew PATH 永不删除。

完整使用说明位于 `packages/docs/docs`。本地启动文档：

```bash
corepack pnpm@10.12.4 install
corepack pnpm@10.12.4 dev
```

## 本地安装 CLI

```bash
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./packages/cli/install.sh
/tmp/nlab-node-env-init-bin/nlab-node-env-init
```

源码旁的安装脚本会从 Rust workspace 在本机编译 CLI。

## 提交前自动打包

安装依赖时，Vite+ 会把仓库 Git hooks 入口配置为 `.vite-hooks`。每次提交前，`vp staged` 只负责触发根任务 `vp run precommit-cli`，不执行格式化或 lint：

1. 为当前机器的 OS/CPU 编译 release binary；
2. 生成 archive 与 SHA-256；
3. 将这两个文件暂存到根 `release/<Cargo version>`，随本次提交一起入库。

因此日常提交无需手动执行 Rust artifact 打包；其他目标平台仍需在对应平台执行 `pnpm release:cli` 后提交。

## 构建与发布

根构建入口为：

```bash
corepack pnpm@10.12.4 build
```

`package.json#build` 进入根 `vite.config.ts` 的 `release` 任务。它先通过 Turbo 构建 `packages/docs`，再分离页面与 CDN assets；CLI archive 保留于根 `release`，不复制入 `dist`：

```text
dist/
├── css/                    # dist/static/css 的 CDN 根镜像
├── js/                     # dist/static/js 的 CDN 根镜像
├── font/                   # dist/static/font 的 CDN 根镜像
├── img/                    # dist/static/img 的 CDN 根镜像
├── media/                  # dist/static/media 的 CDN 根镜像
├── install.sh              # CDN 根入口
├── static/
│   ├── css/
│   ├── js/
│   ├── font/
│   ├── img/
│   ├── media/
│   └── install.sh
└── webserver/
    ├── index.html
    ├── 404.html
    ├── img/
    │   └── terminal.svg
    ├── guide/
    ├── maintainer/
    ├── hashmap.json
    └── install.sh
```

VitePress 固定以 `/node_cli_initializer/` 为部署 base。`dist/static` 保留 canonical asset 集，assembler 同时镜像到 `dist/{css,js,font,img,media}`，使 JS、CSS、字体等以 `https://s1.zhuanstatic.com/u/node_cli_initializer/<category>/...` 访问，不再多一层 `/static`。`terminal.svg` 置 `dist/webserver/img/terminal.svg`，页面引用 `/node_cli_initializer/img/terminal.svg`，不走 CDN。installer 可从 webserver 的 `https://<host>/node_cli_initializer/install.sh` 或 CDN 的 `https://s1.zhuanstatic.com/u/node_cli_initializer/install.sh` 获取；根、`static`、`webserver` 三份字节相同。其默认从 GitLab `master/release/<version>` 下载 archive，仍可用 `NLAB_RELEASE_BASE_URL` 在运行时覆盖。

### 手动准备指定平台 artifact

```bash
corepack pnpm@10.12.4 release:cli
corepack pnpm@10.12.4 release:cli -- darwin-x86_64
```

支持 label：`darwin-arm64`、`darwin-x86_64`、`linux-arm64`、`linux-x86_64`。

### 本机 HTTPS 验证

本地 server 以 `dist/webserver` 为页面根，并映射 `/node_cli_initializer`、CDN 根目录、兼容 `/static` 与 `/release`。可分别测试 installer：

```bash
corepack pnpm@10.12.4 build
./packages/docs/scripts/serve-release.sh 8443
```

另开终端：

```bash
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

# 兼容检查：同字节的 dist/static 副本
curl --cacert .local-release/localhost.crt https://localhost:8443/static/install.sh
```

installer 会先检查当前平台是否已发布，再下载 archive/checksum 并校验 SHA-256。

## 开发门禁

```bash
corepack pnpm@10.12.4 install --frozen-lockfile
corepack pnpm@10.12.4 test
corepack pnpm@10.12.4 check

cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
```

Docker/manual destructive E2E 由使用者执行。
