# nlab-node-env-init

原生 Rust CLI，用交互方式初始化 macOS/Linux 的 Node 与 pnpm 工具链。

交付物只有一个 native binary：`nlab-node-env-init`。不再发布 npm package、npx 入口、JavaScript launcher 或 platform npm package。

## 使用

第一版只保留根命令、`--help` 与 `--version`：

```bash
nlab-node-env-init
nlab-node-env-init --help
nlab-node-env-init --version
```

不支持 `--mode`、`--manager`、`--yes`、`--proxy` 等业务参数；选择与两次授权均在 TTY 中完成。未知参数和位置参数返回 exit code `2`。

首次预览确认前不修改环境。安装/配置完成后会 fresh 探测清理范围并进行第二次确认；若拒绝，已完成的新安装保留，旧环境不删，程序以 exit code `1` 报告“清理未完成”。

## 两种模式

### 保守

- 仅复用已存在的 nvm 或 fnm；两者都有时由用户选择；没有 manager 时可明确转激进模式。
- 安装固定矩阵：14.21.3/7.4.1、16.19.0/7.4.1、20.11.0/9.7.0、22.21.0/10.12.4、24.15.0/10.12.4。
- Node 14/16 用 npm-global pnpm；Node 20+ 只有在 `pnpm` 与 `pnpx` 皆确属目标 Corepack shim 时才采用 Corepack，否则回退 npm-global。
- 安装成功后重新盘点 PATH、nvm/fnm、Homebrew、PNPM_HOME 与 `@pnpm/exe`；仅清理可证明归属的非保留 provider。未知项只报告。

### 激进

- 复用 canonical `$HOME/.vite-plus/bin/vp`，否则下载后执行 Vite+ 上游 installer；下载命令显式使用 taobao registry、Node mirror 与当前 session proxy。
- 安装 default Node/default pnpm，独立预装五个 Node 与三个 pnpm 版本，不建立持久 pair 映射。
- 安装 nrm，修复 `zz`，移除 `.nrmrc` 中的 custom `taobao` 覆盖，最终 `nrm use taobao`；Vite+ 的 bootstrap 下载仍显式注入 registry，不能依赖后置 nrm 配置。
- fresh 盘点 nvm/fnm/Homebrew/PNPM_HOME/Bun globals，同名选择本机最高 exact semver；只发一条 `vp install -g ...`，即使该批量命令失败也必定回读一次 `vp list -g --json`。
- cleanup 只在第二次授权后执行。shell、nvm/fnm、Homebrew、PNPM_HOME 和 Bun globals 按精确范围处理；引用只警告，不改写、不停进程。

`.proto` 完全不读取、不检测、不修改、不删除。Bun runtime、通用 pnpm store/cache、generic Homebrew PATH 也不删。

## 本地构建与单测

```bash
cargo fmt --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets --all-features
cargo build --release
./target/release/nlab-node-env-init --help
```

本任务不运行 Docker/manual E2E；由使用者执行。

## 安装脚本

在源码旁直接测试安装脚本（只写入临时目录）：

```bash
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./install.sh
```

它会本地 `cargo build --release`，再把 binary 安装到指定目录。

发布静态站点时，每个平台 runner 分别生成 artifact。例如本机 HTTPS 复验：

```bash
./scripts/package-release.sh https://localhost:8443/nlab-node-env-init/releases
./scripts/serve-release.sh 8443

curl --cacert .local-release/localhost.crt \
  https://localhost:8443/nlab-node-env-init/install.sh | \
  NLAB_INSTALL_CA_CERT="$PWD/.local-release/localhost.crt" \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```

最终部署时运行同一打包脚本并传入正式 `https://<host>/nlab-node-env-init/releases`，发布整个 `release-site/`：

```text
nlab-node-env-init/install.sh
nlab-node-env-init/releases/2.0.2/nlab-node-env-init-<platform>.tar.gz
nlab-node-env-init/releases/2.0.2/nlab-node-env-init-<platform>.tar.gz.sha256
```

因此域名只需托管静态文件，但不能只托管孤立的 `install.sh`：脚本还需要同站点的 archive 与 SHA-256 文件。
