# 详细配置

`nlab-node-env-init zz` 只操作当前目录的项目契约，不安装或清理全局 Node manager。运行前需已有合法、根节点为 object 的 `package.json`，并已完成机器初始化以提供 Vite+。

## Node 与 pnpm 选择

四组预置复用机器初始化支持的固定矩阵：

| Node    | 推荐 pnpm |
| ------- | --------- |
| 16.19.0 | 7.4.1     |
| 20.11.0 | 9.7.0     |
| 22.21.0 | 10.12.4   |
| 24.15.0 | 10.12.4   |

自定义 Node 与 pnpm 都必须是 exact semver，例如 `20.11.1`，不接受 `20`、`lts/*`、`^20.0.0` 等范围。pnpm 10 中低于稳定版 10.1.0 的版本尚无 `approve-builds`，无法兑现本流程的服务端免交互契约，因此会在 mutation 前拒绝；请选择稳定版 10.1.0 或更高版本。

自定义 Node 的推荐 pnpm 按当前支持矩阵分段：Node `<=16` 推荐 `7.4.1`，Node `17..=20` 推荐 `9.7.0`，Node `>=21` 推荐 `10.12.4`。推荐值只是快速选择，不代表任意自定义组合已通过本工具兼容性验证。

## 三个固定目标

### `.nvmrc`

不存在时创建，存在时原子更新为所选 exact Node 与尾换行：

```text
24.15.0
```

目录或 symlink 会在 mutation 前被拒绝，避免覆盖不明确目标。

### `.node-version`

最终必须是相对 symlink：

```text
.node-version -> .nvmrc
```

正确链接保持不变。普通文件、指向其他位置的链接和 broken symlink 会在计划中标为替换；目录或其他特殊文件拒绝处理。相对链接保证项目目录移动后仍有效，并让只识别 `.node-version` 的工具与 `.nvmrc` 共享唯一事实。

### `package.json`

只设置 `packageManager`，保留其他字段，不额外写 `engines.pnpm`：

```json
{
  "packageManager": "pnpm@10.12.4"
}
```

`engines.pnpm` 是兼容范围门禁，不负责选择执行版本；把二者混写可能在迁移前先被旧 pnpm 拒绝。

## pnpm build-script 授权

### pnpm 7/9

这些版本没有 `approve-builds` 阶段。CLI 执行正常安装，再执行 frozen install 验证声明与 lockfile。

### pnpm 10.1+

CLI 的顺序是：

```sh
vp install -- --config.strict-dep-builds=false
vp pm approve-builds
vp install --frozen-lockfile
```

1. 首次安装关闭 strict failure，但仍保留 pending build 信息。
2. 在当前 TTY 由 Vite+ 转发原生 `approve-builds`，让开发者逐项允许或拒绝。
3. 执行 frozen install，验证可由服务端复现。

不会传 `--all`，也不会写 `dangerouslyAllowAllBuilds`。pnpm 10.1+ 与 11 的 policy 格式不同，因此由所选 pnpm 自己维护 `onlyBuiltDependencies`、`ignoredBuiltDependencies` 或 `allowBuilds`，CLI 不手写 YAML。

完成后应提交 lockfile 与实际变化的 policy 文件。此后服务端只需：

```sh
vp install --frozen-lockfile
```

## 计划、并发与失败

- 所有 JSON、semver、文件类型与 symlink 目标先预检；首次确认前零修改。
- 固定目标在同目录原子替换，并保留原权限；若读取后被其他进程改动，拒绝覆盖。
- 三个声明写入中途失败时，只恢复仍能证明属于本次写入的内容。
- 依赖安装、approval 或 frozen verify 失败会停止后续步骤并返回业务失败；已经写入的项目声明和 package manager 产物会明确列出，不宣称自动回滚。
- 重跑相同选择是幂等的，可在修复依赖问题后重新执行 `nlab-node-env-init zz`。

`zz` 不读取 npm registry 凭据，也不会把 auth token、proxy credential 写入项目或普通日志。
