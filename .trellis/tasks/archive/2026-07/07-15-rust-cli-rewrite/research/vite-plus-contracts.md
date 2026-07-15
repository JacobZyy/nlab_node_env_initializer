# Vite+ / provider 外部契约核验

## 核验基线

- 上游仓库：<https://github.com/voidzero-dev/vite-plus>
- 本次读取 commit：`7062bfd849bd5a75be3f95a4f3137ebba1c32281`
- 两份本地流程文档仍为产品行为真源；本研究只验证命令是否真实存在及机器输出形状。

## 已确认契约

### Vite+ env

- `vp env setup` 创建/刷新 `VP_HOME/bin` 的 env 与 shims；`--env-only` 是已存在的上游参数，但本任务使用公开主命令 `vp env setup`。
- `vp env install <VERSION>` 可独立预装 Node version。
- Node 与 package-manager resolution 分属不同声明源，故可用短命临时 fixture 预热 pnpm cache，而不保存 Node/pnpm pair。

来源：

- [`crates/vite_global_cli/src/cli.rs`](https://github.com/voidzero-dev/vite-plus/blob/7062bfd849bd5a75be3f95a4f3137ebba1c32281/crates/vite_global_cli/src/cli.rs)
- [Vite+ environment guide](https://viteplus.dev/guide/env)

### 单次批量 global install

- `vp install -g` 的 `packages` 是 `Option<Vec<String>>`，一条命令可接收多个 package spec。
- 上游 global installer 以有限 concurrency 调度；首次错误后停止调度新 package，已在途 package 仍可能完成。
- 因而命令非零不等于全部失败，也不能证明所有目标均已尝试；必须回读实际状态。

来源：

- [`crates/vite_pm_cli/src/cli.rs`](https://github.com/voidzero-dev/vite-plus/blob/7062bfd849bd5a75be3f95a4f3137ebba1c32281/crates/vite_pm_cli/src/cli.rs)
- [`crates/vite_global_cli/src/commands/global/install.rs`](https://github.com/voidzero-dev/vite-plus/blob/7062bfd849bd5a75be3f95a4f3137ebba1c32281/crates/vite_global_cli/src/commands/global/install.rs)

### `vp list -g --json`

- 无 global 时 stdout 为 `[]`。
- 有 global 时 stdout 为 `PackageMetadata[]`；字段使用 camelCase。
- 本 CLI 只把 `name`、`version` 作为迁移结果判据，其余字段容忍新增，避免与上游完整内部 metadata 耦合。

当前上游字段：

```text
name, version, installId, platform, bins, jsBins,
binsRestricted, manager, installedAt
```

来源：

- [`crates/vite_global_cli/src/commands/global/packages.rs`](https://github.com/voidzero-dev/vite-plus/blob/7062bfd849bd5a75be3f95a4f3137ebba1c32281/crates/vite_global_cli/src/commands/global/packages.rs)
- [`crates/vite_global_cli/src/commands/env/package_metadata.rs`](https://github.com/voidzero-dev/vite-plus/blob/7062bfd849bd5a75be3f95a4f3137ebba1c32281/crates/vite_global_cli/src/commands/env/package_metadata.rs)

## pnpm / Homebrew 清理边界

- pnpm standalone 官方卸载是删除 `PNPM_HOME` 并清 shell 定义；npm 安装则用 npm global remove。store 删除是另一步，本任务明确不做。
- Homebrew `brew uses --installed <formula>` 用于列出已安装依赖方；标准卸载用 `brew uninstall <formula>`。本任务禁用 `--ignore-dependencies`。

来源：

- [pnpm uninstall](https://pnpm.io/uninstall)
- [Homebrew manpage](https://docs.brew.sh/Manpage)

## 设计结论

- global migration 严格只发一条批量命令，命令结束后无条件回读。
- JSON decoder 只要求 `name/version`，不复制 Vite+ 全量 metadata 类型。
- provider delete 走 provider 官方命令；未知路径与未知内容只报告。
