# nlab-node-env-init

原生 Rust CLI，用交互方式统一初始化 macOS/Linux 的 Node 与 pnpm 工具链。仓库同时包含 VitePress 文档站与静态发布汇装；Node 侧不提供 npm/npx/JavaScript launcher。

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

完整使用说明见 `apps/docs/docs/`；本地启动：

```bash
corepack pnpm@10.12.4 install
corepack pnpm@10.12.4 dev
```

## Monorepo

```text
src/ + Cargo.toml                 Rust CLI
apps/docs/                        VitePress 文档站
packages/cli-release/artifacts/   预编译 Rust release staging
release/install.sh.in             hosted installer 模板
webserver/server.mjs              最终静态服务入口
```

固定工具版本：

```text
Node 24.15.0
pnpm 10.12.4
Turbo 2.10.5
Vite+ 0.2.4
VitePress 1.6.4
Rust >= 1.85
```

Turbo 负责任务调度；Vite+ `vp exec` 执行 VitePress CLI。VitePress 继续使用其官方 Vite 依赖，不全局 alias 到 Vite+ core。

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

Docker/manual destructive E2E 仍由使用者执行，本任务不运行。

## 本地安装 CLI

```bash
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./install.sh
/tmp/nlab-node-env-init-bin/nlab-node-env-init
```

源码旁 `install.sh` 会本机执行 Cargo build。

## 发布

公司 FE 构建服务器无 Rust，故发布分两段。

### 1. Rust runner 准备 artifact

在各目标平台分别执行：

```bash
corepack pnpm@10.12.4 release:cli
```

或显式指定 platform label：

```bash
corepack pnpm@10.12.4 release:cli -- darwin-x86_64
```

产物写入：

```text
packages/cli-release/artifacts/<Cargo version>/
├── nlab-node-env-init-<platform>.tar.gz
└── nlab-node-env-init-<platform>.tar.gz.sha256
```

支持 label：`darwin-arm64`、`darwin-x86_64`、`linux-arm64`、`linux-x86_64`。

### 2. Node-only FE build

```bash
NLAB_RELEASE_BASE_URL=https://<host>/nlab-node-env-init/releases \
  corepack pnpm@10.12.4 build
```

此命令只消费预编译 staging，不调用 Cargo，生成：

```text
dist/
├── static/
│   ├── css/
│   ├── js/
│   ├── font/
│   ├── img/
│   ├── media/
│   ├── index.html
│   └── nlab-node-env-init/
│       ├── install.sh
│       └── releases/<version>/...
└── webserver/
    └── server.mjs
```

`dist/static` 是 web root；正式 installer URL 为：

```text
https://<host>/nlab-node-env-init/install.sh
```

### 本机 HTTPS 验证

未设置 `NLAB_RELEASE_BASE_URL` 时，build 默认嵌入 localhost URL：

```bash
corepack pnpm@10.12.4 build
./scripts/serve-release.sh 8443
```

另开终端：

```bash
curl --cacert .local-release/localhost.crt \
  https://localhost:8443/nlab-node-env-init/install.sh | \
  NLAB_INSTALL_CA_CERT="$PWD/.local-release/localhost.crt" \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```

installer 会先检查当前平台是否已发布，再下载 archive/checksum 并校验 SHA-256。
