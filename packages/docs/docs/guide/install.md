# 快速开始

## 支持平台

- macOS：Apple Silicon、x86_64
- Linux：aarch64、x86_64

release 若无当前平台 archive，installer 下载前即报错。

## 1. 安装 CLI

```sh
curl -fsSL https://nlabtool.zhuanspirit.com/node_cli_initializer/install.sh | sh
```

默认写入 `~/.local/bin/nlab-node-env-init`。临时改目录：

```sh
curl -fsSL https://nlabtool.zhuanspirit.com/node_cli_initializer/install.sh | \
  NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh
```

脚本由 GitLab `master/release/<version>` 取 `tar.gz` 与 `.sha256`，验后始装；无 npm package、JavaScript launcher、platform npm package。

## 2. 初始化机器

```sh
nlab-node-env-init
```

- **保守**：复用 nvm/fnm，补固定 Node/pnpm。
- **激进**：迁至 Vite+，迁 global package，再授权清旧环境。

首次确认前零修改；destructive cleanup 前 fresh 探测、再确认。详见[模式选择](/guide/modes)。

## 3. 固化项目

`zz` 与前置模式解耦。它 fresh 验证 Vite+、nvm、fnm 中能提供所选 exact Node/pnpm 的执行器；唯一候选直用，多个候选询问。保守模式无 Vite+ 亦可执行。

在含合法 `package.json` 的项目根执行：

```sh
cd /path/to/project
nlab-node-env-init zz
```

其序：

1. 选预置或自定义 exact Node。
2. 选推荐或自定义 exact pnpm。
3. 预览 `.nvmrc`、`.node-version`、`package.json` 与安装动作。
4. 确认后写声明，并由所选执行器调用 exact pnpm 安装依赖。
5. pnpm 10.1+ 若有 pending build script，转入原生 `approve-builds`；随后 frozen verify。

`zz` 仅收 TTY 交互。`nlab-node-env-init zz extra`、其他位置参数或业务 flags 皆返 exit code `2`。冲突与版本规则见[项目契约](/guide/configuration)。

## 4. 提交契约

```sh
git status --short
git diff -- .nvmrc .node-version package.json pnpm-lock.yaml pnpm-workspace.yaml
```

提交 `.nvmrc`、`.node-version`、`package.json`，及本次变动之 lockfile、pnpm build policy。policy 可在 `package.json` 或 `pnpm-workspace.yaml`。

服务端不跑 approval UI，只执行：

```sh
pnpm install --frozen-lockfile
```

若失败，应在本地补全并提交 lockfile/policy；勿于服务端全量放行 build script。

## 源码旁安装

仓库根执行：

```sh
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./packages/cli/install.sh
/tmp/nlab-node-env-init-bin/nlab-node-env-init
```

此径本机跑 `cargo build --release`；hosted installer 则静态下载。
