# Design

## 1. 状态模型

- `ManagerSnapshot.name` 增加 `vite-plus`；`proto` 仅表示 legacy snapshot。
- `EnvironmentSnapshot.environment` 增加 `vitePlusHome`，保留 `protoHome` 供只读盘点。
- `UserChoices.globalProvider` 改为 `bun | vite-plus`。
- `AssetConsumer` 用 `vite-plus` 替换目标 `proto` consumer。
- aggressive preview/report 使用 `vitePlusVersion` 和 Vite+ provider；不再暴露 proto 安装计划。

## 2. Vite+ 安装器

新增 `src/lib/managers/vite-plus.ts`，职责限定为：

1. 根据 `platform/arch` 选择锁定的 Vite+ CLI tgz；macOS arm64 同时选择 x64 CLI。
2. 从已门禁 cache 解包 `package/vp`，生成与官方 installer 等价的 wrapper `package.json`。
3. 通过 CLI 执行 wrapper dependency 安装、`vp env setup --env-only`、Node manager setup。
4. macOS arm64 下临时把 x64 CLI 作为 external node shim，在 Rosetta 上下文预装 Node 14 x64；不改变正式 native CLI/current symlink。
5. 为每组 matrix 创建隔离 fixture：`.node-version` 声明 Node，`package.json#packageManager` 声明 pnpm；执行 shim 触发官方解析和下载。
6. 无 pnpm 声明 fixture 只预装/验证当次解析到的 latest，不写入静态 matrix。
7. 首次或 existing default 无效时设置锁定 Current Node；有效 existing default 原样保留。
8. global package 使用 `vp install -g ... --node <locked-current>`。

安装器只使用 Vite+ 公开 CLI 与目录入口，不读取或写入其私有下载缓存结构。

## 3. Asset gate

- `constants.ts` 锁定 Vite+ 版本、bootstrap pnpm 版本、平台包名与官方 digest。
- curl gate 验证目标平台 CLI tgz；macOS arm64 将 x64 CLI 列为 required。
- Node archive/checksum继续由现有 curl gate 覆盖；package metadata/包下载由隔离 `VP_HOME` 的 Vite+ consumer stage 验证。
- consumer stage 在临时目录完整执行 Vite+ 安装、matrix fixture、latest pnpm 与待迁移 global package 安装；成功后才允许 backup/mutation。
- 所有子进程继承本次 proxy、npmmirror Node dist 与 `zz` package registry。

## 4. Legacy manager 盘点

- 保留 proto snapshot parser，但改名/注释明确为 legacy-only。
- 增加 `.proto/tools/node/*` Node 安装与 global package 盘点，复用现有 SemVer 去重与异常分类。
- aggressive 执行只删除 rcfile 中 nvm/fnm/proto 的已知 marker/初始化行，不删除 `.proto`。
- report 单独提示 `.proto` 已保留、如需删除必须人工确认。

## 5. Shell 与项目迁移

- Vite+ shell block source `$HOME/.vite-plus/env` 或 Fish 对应 env 文件，marker 与原有 block helpers 保持一致。
- fresh-shell verify 断言 `vp/node/pnpm` 均解析到 Vite+ standalone/shim 路径。
- `.nvmrc` 窄迁移发生在当前 `cwd`：仅接受现有版本解析器认可的声明；目标不存在时事务性写 `.node-version`，目标已存在时不覆盖。

## 6. 执行顺序与回滚

保持：snapshot → choices → preview → network/consumer stage → backup → detach legacy shell → install Vite+ → migrate globals → verify → optional cleanup。

- 新建 Vite+ home 失败时回滚删除新目录并恢复 rc/project 文件。
- 已有兼容 Vite+ home 复用其有效 default，不覆盖用户选择；只追加缺失 runtime/package。
- rcfile、`.node-version`、Vite+ config/wrapper 与 `bin` shims 进入事务 backup；symlink 保留类型与 relative target，回滚删除本次新建 shim。
- 已下载的 Vite+ runtime/package 目录是按版本追加的可复用缓存，失败回滚不删除；它们不成为 shell 权威入口。
- `.proto` 从不进入删除计划。

## 7. 测试设计

- 单元：platform asset、install command、default preservation、fixture、shell、snapshot、legacy proto inventory、plan/output、rollback。
- Docker E2E：Node 14/16/Current fixture 往返、declared pnpm、latest pnpm、shim 路径、macOS arch 条件、global CLI Current Node。
- 当前会话不运行 Docker E2E，只执行 `bash -n` 和全部本地 TypeScript 质量门禁。

## 8. 残留规则

最终 `rg -i proto` 允许出现的内容仅限 legacy 检测、盘点、脱离、保留提示及相应测试/迁移文档；任何 installer/provider/asset/preview target 残留均视为失败。
