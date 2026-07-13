# proto 0.58.2 兼容性 Spike

> 实测日期：2026-07-13。全部安装与写操作限定在 `/tmp` 临时 HOME；未修改用户 HOME。

## 1. 锁定版本与插件

- proto：`0.58.2`，GitHub Release `v0.58.2`，发布日期 2026-07-02。
- builtin Node plugin：`node_tool 0.17.9`，要求 proto `>=0.46.0`。
- builtin pnpm plugin：`node_depman_tool 0.18.1`，要求 proto `>=0.56.0`。
- 因此本轮最低兼容 proto 版本锁定为 `0.58.2`；已有更旧 proto 不直接复用，升级仍需用户确认。

官方 installer 已实测支持：

```bash
curl -fsSL https://moonrepo.dev/install/proto.sh \
  | bash -s -- 0.58.2 --yes --no-profile
```

`PROTO_HOME` 可定向到临时目录；installer 不修改 profile。当前 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY` 环境下 binary 下载成功。

## 2. 精确配置

可被 proto 0.58.2 解码并生效的 global `.prototools`：

```toml
[settings]
telemetry = false
auto-install = false

[tools.node]
dist-url = "https://npmmirror.com/mirrors/node/v{version}/{file}"

[tools.npm]
shared-globals-dir = true

[tools.pnpm]
registry-url = "https://rcnpm.zhuanspirit.com"
shared-globals-dir = true
```

关键边界：

- `dist-url` 不是 base URL，必须包含 `v{version}/{file}`。只写 `https://npmmirror.com/mirrors/node/` 会把 archive 与 checksum 都请求到目录 URL，最终报 `Failed to create ~/.proto/temp/node/.../.`。
- `registry-url` 不能带尾 `/`。带尾 `/` 会生成 `https://rcnpm.zhuanspirit.com//pnpm/` 并返回 404。
- Node plugin 版本列表仍请求 `https://nodejs.org/download/release/index.json`；`dist-url` 只覆盖 archive/checksum，符合原网络设计。
- pnpm 10.12.4 tarball 可通过无尾 `/` 的 `zz` registry 正常解析、下载并安装。

## 3. 安装、pin 与 shim 顺序

实测顺序：

1. 安装 proto 0.58.2。
2. 写入 `telemetry=false`、`auto-install=false` 与 tool 配置。
3. `proto install node 24.15.0`。
4. `proto pin --to global node 24.15.0`。
5. `proto install pnpm 10.12.4`。
6. 安装全部精确版本并生成 shims 后，才把 `auto-install` 改为 `true`。

当前命令不是 `proto pin --global`；0.58.2 使用 `proto pin --to global <tool> <version>`。

pnpm 在 Node 尚未安装并成为可解析 default 时会报：

```text
pnpm requires node to function correctly, but it has not been installed.
```

因此 dependency manager 安装必须晚于 Node install + initial global pin。已有有效 proto default 时保持用户 default，可用显式 `PROTO_NODE_VERSION` 为安装上下文提供 Node，不覆盖 global pin。

## 4. 声明检测

proto 0.58.2 + builtin plugins 实测识别：

- Node：`.nvmrc`、`.node-version`、`package.json#engines.node`、`package.json#devEngines.runtime`。
- pnpm：`package.json#packageManager`、`package.json#devEngines.packageManager`。

trace 均显示 `Detected version from tool's ecosystem`，随后解析到本地安装的精确版本。`~/.proto/shims` 必须在 PATH 中；auto-install 依赖已生成 shim。

## 5. shared globals 实测缺陷

`node_depman_tool 0.18.1` 的 `shared-globals-dir=true` 会向 pnpm 子进程注入：

```text
pnpm_config_global_dir
pnpm_config_global_bin_dir
```

但 pnpm 10.12.4 不读取这两个名称；它读取 `npm_config_global_dir` / `npm_config_global_bin_dir`，或命令参数 `--global-dir` / `--global-bin-dir`。直接执行 `pnpm add -g` 因此报：

```text
ERR_PNPM_NO_GLOBAL_BIN_DIR Unable to find the global bin directory
```

本任务不能只开启 proto 配置后假设其生效。初始化器执行 pnpm global 安装时必须显式追加：

```bash
--global-dir "$PROTO_HOME/tools/node/globals" \
--global-bin-dir "$PROTO_HOME/tools/node/globals/bin"
```

实测 pnpm 10.12.4 使用上述参数可把 `nrm@1.3.1` 安装到共享目录并生成可执行 bin。验收必须检查实际目录、bin 与固定 runtime，不只检查 `.prototools` 文本。

## 6. nrm 兼容矩阵

- `nrm@2.0.0+` 声明 `node >=18`，不能用于 Node 14/16。
- `nrm@1.3.1` 无 `engines` 限制；已在 fnm 管理的 Node 14.21.3、16.20.0 临时 prefix 中完成安装，并通过 `nrm --version`、`nrm ls`。
- 当前 Bun global `nrm` 为 symlink，目标脚本 shebang 是 `#!/usr/bin/env node`；它不固定 Bun runtime。

保守方案 Node provider 先锁定 `nrm@1.3.1` 覆盖五组 Node。Bun/proto shared provider 仍须用固定 Current runtime wrapper，不能直接暴露原 shebang。

## 7. 实现约束更新

- 常量锁定 proto `0.58.2`、Node plugin `0.17.9`、depman plugin `0.18.1`、legacy nrm `1.3.1`。
- Node mirror 保存为 proto 模板与 manager base URL 两种不同类型，禁止复用同一字符串。
- package registry 需同时提供 canonical base URL 与 proto 无尾斜杠形式，避免字符串拼接产生 `//`。
- proto adapter 必须验证真实 plugin metadata；最低版本不足时只展示升级影响并等待确认。
- shared globals 验证必须执行真实 staged global install，不能只依赖 config/debug 输出。
