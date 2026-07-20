# 项目契约

`nlab-node-env-init zz` 仅改当前项目，不装、删全局 manager。须有合法 object 根 `package.json`，并有能提供所选 exact Node/pnpm 的 Vite+、nvm 或 fnm。

## 版本

项目预置四组：

| Node    | pnpm    |
| ------- | ------- |
| 16.19.0 | 7.4.1   |
| 20.11.0 | 9.7.0   |
| 22.21.0 | 10.12.4 |
| 24.15.0 | 10.12.4 |

自定义值须为 exact semver，如 `20.11.1`；拒绝 `20`、`lts/*`、`^20.0.0`。pnpm 10 低于稳定版 10.1.0 尚无 `approve-builds`，mutation 前即拒；可选稳定版 10.1.0+ 或 11。

自定义 Node 推荐：`<=16` 用 `7.4.1`，`17..=20` 用 `9.7.0`，`>=21` 用 `10.12.4`。此乃推荐，非任意组合之兼容担保。

## 三个目标

### `.nvmrc`

写 exact Node 与尾换行：

```text
24.15.0
```

目录或 symlink 拒绝覆盖。

### `.node-version`

终态为相对 symlink：

```text
.node-version -> .nvmrc
```

正确链接不动；普通文件、他向链接、broken symlink 列入替换；目录及特殊文件拒绝。

### `package.json`

仅设 `packageManager`，余字段皆留：

```json
{
  "packageManager": "pnpm@10.12.4"
}
```

不写 `engines.pnpm`；其管兼容范围，不选执行版本。

## 执行器

版本选择后，`zz` 在无项目声明的短命目录 fresh 验证执行器：

- Vite+：`vp --version` 成功；可按声明 provision exact pair。
- nvm/fnm：所选 Node 与对应 pnpm 均须直接回读 exact version。

唯一候选直用；多个候选询问。无候选则在项目 mutation 前停止；`zz` 不擅装 custom 全局 pair。

## build-script 授权

pnpm 7/9 无 approval 阶段：正常安装，继以 frozen install 验证。

pnpm 10.1+ 依次执行：

```sh
pnpm install --config.strict-dep-builds=false
pnpm approve-builds
pnpm install --frozen-lockfile
```

Vite+ 执行器使用等价的 `vp install` / `vp pm approve-builds`；nvm/fnm 在 exact Node 下直调 pnpm。首步保留 pending 信息；次步由当前 TTY 逐项决；末步验服务端可复现。CLI 不传 `--all`，不写 `dangerouslyAllowAllBuilds`，亦不手写 pnpm 10/11 policy YAML。提交实际变化之 lockfile 与 policy。

## 并发与失败

- JSON、semver、文件类型、symlink 目标皆先检；首次确认前零修改。
- 固定目标原子替换并保权限；读后若被并发改动，拒绝覆盖。
- 声明写入中途失败，只恢复仍可证明为本次所写者。
- install、approval、frozen verify 失败即停；已写声明及 package manager 产物照实列出，不伪称回滚。
- 同选重跑幂等。

`zz` 不读 npm auth，亦不把 token、proxy credential 写入项目或普通日志。
