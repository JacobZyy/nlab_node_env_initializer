# Design：`zz` 项目工具链快速迁移与文档重构

## 1. 设计结论

`zz` 与现有机器初始化是两个明确入口，但共用同一个原生 binary、错误边界、prompt adapter、command runner 与 runtime context：

```text
parse exact entry
  ├─ empty -> existing machine initializer
  └─ zz    -> project preflight -> choose -> immutable preview -> confirm
             -> atomic declarations -> local install/approval -> frozen verify
             -> typed report/exit
```

`zz` 不重复管理全局 Node 环境。它把项目选择写成 Vite+、nvm/fnm 与 pnpm 均可消费的仓库契约，再用 Vite+ 按该契约完成本地依赖安装及 pnpm build-script 决策。

## 2. CLI 与模块边界

- `cli.rs` 新增 `Entry::Zz`，只接受 argv 恰为 `["zz"]`；根命令行为不变。
- `Prompter` 新增文本输入能力；production 用 `cliclack`，测试用 scripted adapter。
- `lib.rs` 负责 TTY、`HomePaths`、runner/prompt 建立与入口分派。
- 新增 `quick_migrate.rs`，拥有项目事实、计划、纯变换、受限文件 mutation 与命令顺序。
- 版本常量仍只由 `model.rs::TOOLCHAINS` 持有；项目预置通过排除 Node 14 得到四组，不复制字符串常量。
- 外部进程仍只能经过 `Runner`；`zz` 不直接用 `std::process::Command`。

## 3. 交互与版本选择

Node 选择项稳定为：

1. Node `16.19.0` / 推荐 pnpm `7.4.1`
2. Node `20.11.0` / 推荐 pnpm `9.7.0`
3. Node `22.21.0` / 推荐 pnpm `10.12.4`
4. Node `24.15.0` / 推荐 pnpm `10.12.4`
5. 自定义 exact Node

自定义 Node 的推荐 pnpm 由现有矩阵按 major 分段：`<=16` 取 `7.4.1`，`17..=20` 取 `9.7.0`，`>=21` 取 `10.12.4`。这是推荐值而非兼容性承诺；随后始终让用户选择“使用推荐值”或输入 custom exact pnpm。

所有输入以 `semver::Version::parse` 验证，非法值留在 prompt 内重输，不进入 plan。

## 4. 项目事实与文件 mutation

仅处理 canonical 当前目录的固定 child：

- `.nvmrc`
- `.node-version`
- `package.json`

preflight 一次读取并保存原 bytes、mode、文件类型和 symlink target：

- `package.json` 必须是无 symlink 的 regular file，JSON 根节点为 object。
- `.nvmrc` 可不存在或是无 symlink regular file；目录/symlink 拒绝。
- `.node-version` 可不存在、regular file 或 symlink；目录/其他类型拒绝。正确的相对 `.nvmrc` symlink 记为 no-op；其余 file/link 记为 replace。
- mutation 前再次比较原 bytes/metadata，发现并发变化即拒绝覆盖。

`.nvmrc` 与 `package.json` 以同目录临时文件、permission preserve、flush/sync、atomic rename 写入；symlink 使用同目录临时链接后 rename。计划取消时未有 mutation。三个声明写入中途失败时，只对仍可证明为本次写入值的项目文件尝试窄恢复；依赖安装开始后不宣称可回滚 `node_modules`、lockfile 或 pnpm policy。

`package.json` 用 `serde_json::Map` 保留未知字段，写 pretty JSON 与尾换行，只设置：

```json
{
  "packageManager": "pnpm@10.12.4"
}
```

不会写 `engines.pnpm`，因其是兼容门禁而非版本选择，并可能让旧 pnpm 在迁移前直接失败。

## 5. Vite+ 与 pnpm approval 流程

`zz` preflight 要求 canonical `$VP_HOME/bin/vp` 可运行；默认 `$VP_HOME` 为 `~/.vite-plus`。命令 cwd 固定为项目根，output 继承终端，proxy 环境沿用 session。

### pnpm 7/9

```text
vp install
vp install --frozen-lockfile
```

这些版本没有 approve-builds，依赖 lifecycle scripts 依其版本默认规则执行。

### pnpm 10.1+

```text
vp install -- --config.strict-dep-builds=false
vp pm approve-builds
vp install --frozen-lockfile
```

- 第一步避免 pnpm 11 在发现 pending build 时立即终止，同时仍让 pnpm 记录待决策 package。
- 第二步继承 TTY，交给所选精确 pnpm 的原生 UI 逐项允许/拒绝；pnpm 自己按版本把 policy 写到 `package.json` 或 `pnpm-workspace.yaml` 并重建已批准 package。
- 不传 package 列表或 `--all`，所以 pnpm 10.12.4 可用，且没有默认全信任旁路。
- 第三步模拟服务端 frozen install 的关键约束。最终提示提交 `.nvmrc`、`.node-version`、`package.json`、lockfile 及 pnpm policy 文件。
- pnpm 10 中 `<10.1.0`（含 prerelease）尚无 `approve-builds`，plan 构造时即拒绝，不写项目文件。

任一命令非零即停止后续命令并返回普通业务错误。声明文件保留并在结果中列明，便于用户修复后重跑；`zz` 重跑保持幂等。

## 6. 测试设计

模块单测覆盖：

- 四预置、自定义 Node/pnpm、推荐映射、非法 semver 重输。
- package JSON 保留字段与只改 `packageManager`。
- `.nvmrc` create/update/idempotent；`.node-version` create/correct/wrong/broken/regular/directory。
- preview 取消零 mutation；preflight error 零 mutation；并发 guard；窄恢复。
- pnpm 7/9 两条命令、pnpm 10/11 三条命令，逐字断言 program/argv/cwd/output/order，且无 `--all`/危险配置。
- 中间命令 failure 停止并产生 partial report。

binary test 覆盖 `zz` 被识别、无 TTY exit `1`、`zz extra` 与未知参数 exit `2`。测试不运行真实 Vite+/pnpm，也不访问网络。

## 7. 文档设计

信息架构调整为：

```text
首页
├─ Why
├─ 快速开始（复用 /guide/install）
├─ 详细配置
├─ 环境初始化
│  ├─ 模式选择
│  ├─ 保守模式
│  ├─ 激进模式
│  └─ 安全边界
└─ 维护者
```

- 首页：痛点、两层方案（机器初始化 + 项目契约）、两条命令、能力边界。
- Why：Node、pnpm、全局 CLI、registry 四类漂移及为何仅装版本管理器仍不足。
- 快速开始：下载安装 binary、运行根初始化、进入项目运行 `zz`、提交声明/policy/lockfile、服务端 frozen install。
- 详细配置：精确输入、文件 before/after、冲突、pnpm approval 版本差异、重跑与失败结果。
- 旧环境模式页继续承担深度说明，不把 `zz` 描述成机器 cleanup。

根 `toolchain-intro.html` 仅用于提炼痛点，不复制其中已经失效的 Bun installer、八 registry、全回滚等方案。

## 8. 兼容、发布与回退

- 这是现有“无 subcommand”契约的一次有意扩展，只增加 `zz`；相关 AGENTS、Trellis backend spec、README 与 help 同步更新。
- 不改 installer、dist assembler、CDN URL、binary 名或 release archive。
- 代码回退可恢复旧 CLI；已写入用户项目的声明由 Git 回退。依赖安装产生的本地内容不由本 CLI 自动删除。
