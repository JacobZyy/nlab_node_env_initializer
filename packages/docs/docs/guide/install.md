# 快速开始

完成后会得到两层结果：开发机具备团队支持的 Node 工具链，业务项目则保存 exact Node/pnpm 与依赖构建授权。

## 支持平台

- macOS：Apple Silicon、x86_64
- Linux：aarch64、x86_64

发布站须先具备对应平台 archive；若未发布，installer 会在下载前明确报错。

## 1. 安装 CLI

```sh
curl -fsSL https://nlabtool.zhuanspirit.com/node_cli_initializer/install.sh | sh
```

默认安装至 `~/.local/bin/nlab-node-env-init`。临时指定目录：

```sh
curl -fsSL https://nlabtool.zhuanspirit.com/node_cli_initializer/install.sh | \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```

CDN 中另有同字节副本：

```sh
curl -fsSL https://s1.zhuanstatic.com/u/node_cli_initializer/static/install.sh | sh
```

脚本默认从 GitLab `master/release/<version>` 下载版本化 `tar.gz` 与 `.sha256`，校验成功后才安装 binary。它不会安装 npm package、JavaScript launcher 或 platform npm package。

## 2. 初始化开发机

```sh
nlab-node-env-init
```

在 TTY 中选择：

- **保守模式**：复用已有 nvm/fnm，补齐固定 Node/pnpm 组合。
- **激进模式**：使用 Vite+，迁移 global package，再确认是否清理旧环境。

首次计划确认前不会修改环境；破坏性清理使用 fresh inventory 再次确认。详见[模式选择](/guide/modes)。

## 3. 固化项目工具链

`zz` 通过 Vite+ 按项目声明调用精确 pnpm。请在上一步选择激进模式，或确认机器上已有本工具安装的 Vite+；只完成保守模式且没有 Vite+ 时，项目 preflight 会在修改文件前停止。

进入已有 `package.json` 的项目根目录：

```sh
cd /path/to/project
nlab-node-env-init zz
```

交互流程会：

1. 选择四组预置之一，或输入自定义 exact Node version。
2. 选择推荐 pnpm，或输入自定义 exact pnpm version。
3. 预览 `.nvmrc`、`.node-version`、`package.json` 及本地依赖安装动作。
4. 确认后写入声明，并由 Vite+ 使用项目所选 pnpm 安装依赖。
5. pnpm 10.1+ 出现待批准 build script 时，进入原生 `approve-builds` 交互，逐项决定后再做 frozen install 复验。pnpm 10 中低于稳定版 10.1.0 的版本尚无该命令，CLI 会在写文件前要求改选版本。

`zz` 仅接受 TTY 交互；`nlab-node-env-init zz extra`、其他位置参数或业务 flags 都返回 exit code `2`。详细文件与冲突规则见[详细配置](/guide/configuration)。

## 4. 提交项目契约

先检查实际变化：

```sh
git status --short
git diff -- .nvmrc .node-version package.json pnpm-lock.yaml pnpm-workspace.yaml
```

提交 `.nvmrc`、`.node-version`、`package.json`，以及本次安装生成或更新的 lockfile 与 pnpm build policy。policy 由所选 pnpm 决定，可能位于 `package.json` 或 `pnpm-workspace.yaml`。

服务端不再运行 approval UI，只按仓库声明执行：

```sh
vp install --frozen-lockfile
```

若 frozen install 失败，应在本地补全并提交 lockfile/policy，而不是在服务端全量放行构建脚本。

## 源码旁本地安装

仓库根执行：

```sh
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./packages/cli/install.sh
/tmp/nlab-node-env-init-bin/nlab-node-env-init
```

此路径会在本机运行 `cargo build --release`，与 hosted installer 的静态下载路径不同。
