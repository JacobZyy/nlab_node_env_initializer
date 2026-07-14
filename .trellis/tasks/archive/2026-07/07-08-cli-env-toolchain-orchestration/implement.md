# Implement Plan: CLI 环境初始化工具增强

> 执行计划。需求见 `prd.md`，技术设计见 `design.md`。
> 实施顺序按依赖链自底向上：基础类型/常量 → 工具函数 → 子命令 → 入口注册。

---

## 全局验证命令（每阶段结束跑）

```bash
pnpm typecheck      # tsc --noEmit，strict 模式零错误
pnpm lint:fix       # @antfu/eslint-config，自动修
pnpm test:run       # vitest run，全绿
pnpm build          # tsdown，产物 dist/index.mjs 生成且可执行
```

---

## 阶段 0：清退旧脚手架代码

**目标**：移除 `src/index.ts` 里"项目名脚手架"逻辑，保留 shebang + 最小入口骨架，为重建让路。

### 0.1 简化 `src/index.ts`
- [ ] 删除 `defineCommand` 内的项目名 prompt 逻辑（`p.text({ message: 'Project name?' })` 等）。
- [ ] 保留 `#!/usr/bin/env node` shebang、imports、`runMain` 骨架。
- [ ] `run()` 改为打印 "TODO: subcommands not yet wired" 占位，确保 `pnpm build` 仍通过。
- [ ] `args` 字段清空（项目名/template/yes 全删，后续阶段重建）。

### 0.2 验证
- [ ] `pnpm typecheck` 通过。
- [ ] `pnpm build` 生成 `dist/index.mjs`。
- [ ] `node dist/index.mjs` 打印占位信息不报错。

---

## 阶段 1：基础类型与常量

**目标**：建 `src/types.ts` + `src/constants.ts`，奠定全项目共享契约。

### 1.1 `src/types.ts`
- [ ] 定义 `InstallMethod` 联合类型（design §2）。
- [ ] 定义 `DetectionResult`、`GlobalPkg`、`NvmVersion`、`MigrationPlan`、`FailureEntry`、`CommandResult` 接口。
- [ ] 定义 `CliContext`（{ yes, registry, verbose }）。
- [ ] 全部 `export interface`/`export type`，符合 spec "named exports"。

### 1.2 `src/constants.ts`
- [ ] `NPM_MIRROR = 'https://registry.npmmirror.com'`
- [ ] `GHPROXY = 'https://ghproxy.com'`
- [ ] `REGISTRIES`（nrm 默认源映射）
- [ ] `MARKER_OPEN = '# >>> nlab-node-env-init'`、`MARKER_CLOSE = '# <<< nlab-node-env-init <<<'`
- [ ] `TOOL_BIN_PATHS`（{ bun: '~/.bun/bin/bun', fnm: '~/.fnm/bin/fnm' }，用 `node:os` homedir 拼接）
- [ ] `SHELL_RC_MAP`（{ zsh: ['.zshrc'], bash: ['.bashrc'], fish: ['.config/fish/config.fish'] }）
- [ ] `NVM_LINE_PATTERNS`（正则数组，design §4.4）

### 1.3 验证
- [ ] `pnpm typecheck` 通过。
- [ ] `pnpm lint:fix` 通过。

---

## 阶段 2：进程执行与日志（`lib/run.ts`）

**目标**：统一 shell 调用入口，所有后续模块依赖它。

### 2.1 实现
- [ ] `run(cmd, args, opts)`: 用 `node:child_process` 的 `spawnSync`。
- [ ] 返回 `{ stdout, stderr, exitCode }`；非零退出抛 `RunError`（自定义 Error 子类，含 cmd/args/stdout/stderr/exitCode）。
- [ ] `opts.verbose=true` 时 `consola.info` 打印完整命令（`pc.dim` 着色）。
- [ ] `opts.timeout` 支持（默认 120s，可覆盖；超时 kill 子进程并抛错）。
- [ ] `opts.env` 支持自定义环境变量（迁移时用绝对路径 npm/fnm 避 PATH 污染）。

### 2.2 单测 `test/run.test.ts`
- [ ] `run('echo', ['hello'])` 返回 stdout 含 'hello'。
- [ ] `run('false')` 抛 `RunError`，exitCode=1。
- [ ] `run('sleep', ['10'], { timeout: 500 })` 超时抛错。

### 2.3 验证
- [ ] `pnpm test:run` 全绿。

---

## 阶段 3：网络下载与解压（`lib/network.ts`）

**目标**：npmmirror 二进制下载 + ghproxy 包装 + zip/tar 解压。

### 3.1 实现
- [ ] `downloadBinary(url, dest, opts)`: 全局 `fetch` 流式写入 dest，进度条用 `p.log.step` 或 consola spinner。
- [ ] 失败重试 1 次（网络抖动兜底）。
- [ ] `extractZip(file, dir)`: `spawnSync('unzip', ['-o', file, '-d', dir])`。
- [ ] `extractTarGz(file, dir)`: `spawnSync('tar', ['-xzf', file, '-C', dir])`。
- [ ] `withGhproxy(url)`: GitHub URL 前缀加 `${GHPROXY}/`。
- [ ] `buildBunUrl(os, arch, registry)`: 构造 `${registry}/-/binary/bun/latest/bun-${os}-${arch}.zip`。
- [ ] `detectPlatform()`: 返回 `{ os: 'darwin'|'linux', arch: 'arm64'|'x64' }`（用 `node:os`）。

### 3.2 单测 `test/network.test.ts`
- [ ] `withGhproxy('https://github.com/x')` === `'https://ghproxy.com/https://github.com/x'`。
- [ ] `buildBunUrl('darwin', 'arm64')` 含 `bun-darwin-arm64.zip`。
- [ ] `detectPlatform()` 在 mac 返回 `{ os: 'darwin', ... }`。
- [ ] 真实下载不测（CI 不稳）。

### 3.3 验证
- [ ] `pnpm test:run` 全绿。

---

## 阶段 4：工具探测（`lib/detect.ts`）

**目标**：对 bun/fnm/corepack/nrm/nvm/node 返回 `DetectionResult`。

### 4.1 实现
- [ ] `detectTool(tool, ctx)`: 统一入口，按 tool 分派到具体探测。
- [ ] `which(tool)`: `run('which', [tool])` 拿路径；失败返回 null。
- [ ] `inferMethodFromPath(path)`: 路径反推 method（design §4.1 矩阵）。
- [ ] `getVersion(tool)`: 调 `<tool> --version`，正则提取版本号。
- [ ] `detectNvm()`: 检查 `$NVM_DIR`（env）或 `~/.nvm` 目录存在 + `versions/node/` 非空。
- [ ] `detectNode()`: `which node` + 反推是否 fnm/nvm 管理下。

### 4.2 单测 `test/detect.test.ts`
- [ ] `inferMethodFromPath('/opt/homebrew/bin/bun')` === `'brew'`。
- [ ] `inferMethodFromPath('/Users/x/.bun/bin/bun')` === `'binary'`。
- [ ] `inferMethodFromPath('/Users/x/.cargo/bin/fnm')` === `'cargo'`。
- [ ] mock `which` 返回值，测各 tool 的 detect 分支。

### 4.3 验证
- [ ] `pnpm test:run` 全绿。

---

## 阶段 5：shell 配置写入（`lib/shell.ts`）

**目标**：标记块幂等追加 + nvm 行删除 + 原子写 + 多 shell 支持。

### 5.1 实现
- [ ] `detectShell()`: `process.env.SHELL` basename 解析，未知默认 zsh（mac 主流）。
- [ ] `getRcFiles(shell)`: 返回 rcfile 绝对路径数组（fish 需 `~/.config/fish/`）。
- [ ] `ensureRcFile(rcfile)`: 不存在则创建（含 fish 的 `mkdir -p`）。
- [ ] `buildSnippet(tool, shell)`: 按 shell 生成 PATH/env 片段（design §R6 矩阵）。
- [ ] `findMarkerBlock(content, tool)`: 返回 `{ start, end }` 行号或 null。
- [ ] `appendMarkerBlock(rcfile, tool, shell)`: 幂等（块存在跳过）。
- [ ] `removeNvmLines(content)`: 按 `NVM_LINE_PATTERNS` 过滤，返回 `{ filtered, removedCount }`。
- [ ] `atomicWrite(rcfile, content)`: 写 tmp → `fs.renameSync`。
- [ ] `writeShellConfig(opts, ctx)`: 编排函数——非 `--yes` confirm → 删 nvm 行 → append 块 → 原子写。

### 5.2 单测 `test/shell.test.ts`
- [ ] `detectShell()` mock `SHELL=/bin/zsh` 返回 `'zsh'`。
- [ ] `buildSnippet('bun', 'fish')` 含 `set -gx PATH`。
- [ ] `buildSnippet('fnm', 'zsh')` 含 `eval "$(fnm env --shell zsh)"`。
- [ ] `findMarkerBlock` 在含标记块的 content 返回正确行号。
- [ ] `removeNvmLines` 对 fixture（含 3 类 nvm 行）返回 removedCount=3 且 filtered 不含 nvm。
- [ ] `appendMarkerBlock` 幂等：连续调 2 次，rcfile 只含 1 个块。
- [ ] 用 `tmpdir` 隔离文件系统。

### 5.3 验证
- [ ] `pnpm test:run` 全绿。

---

## 阶段 6：卸载与安装（`lib/uninstall.ts` + `lib/install.ts`）

**目标**：按 method 卸载旧工具 + 按首选途径安装新工具。

### 6.1 `lib/uninstall.ts`
- [ ] `uninstallTool(tool, method, ctx)`: 按 method 分派（design §4.3）。
  - brew → `run('brew', ['uninstall', tool])`
  - cargo → `run('cargo', ['uninstall', tool])`
  - npm-global → `run('npm', ['rm', '-g', tool])`
  - bun-global → `run('bun', ['rm', '-g', tool])`
  - binary → `fs.rmSync(TOOL_BIN_PATHS[tool])`
  - node-bundled（仅 corepack）→ `run('corepack', ['disable'])`
- [ ] 失败抛错（由调用方包装为 critical FailureEntry）。

### 6.2 `lib/install.ts`
- [ ] `installBun(ctx)`: design §4.2 bun 流程（下二进制 + unzip + chmod）。
- [ ] `installFnm(ctx)`: design §4.2 fnm 流程（brew→cargo→ghproxy 三选一，返回所用 method）。
  - 含 cargo 镜像自动写 `~/.cargo/config.toml`（USTC）。
  - brew 镜像只提示不自动改。
- [ ] `installCorepack(ctx)`: 前置校验 node+bun → `bun add -g corepack` → `corepack prepare pnpm@latest --activate`。
- [ ] `installNrm(ctx)`: 前置校验 bun → `bun add -g nrm` → `nrm add npmmirror` → `nrm use npmmirror`。

### 6.3 验证
- [ ] `pnpm typecheck` 通过（这些函数涉及真实副作用，单测可选；至少类型正确）。
- [ ] 手动在测试机跑 `node dist/index.mjs bun --yes` 验证 bun 装到 `~/.bun/bin`。

---

## 阶段 7：失败清单与确认（`lib/failure.ts` + `lib/confirm.ts`）

### 7.1 `lib/failure.ts`
- [ ] `class FailureList`: 内部 `FailureEntry[]`。
- [ ] `add(entry)`: 追加。
- [ ] `hasCritical()`: 检查 critical=true 条目。
- [ ] `printSummary()`: consola 表格输出（步骤/目标/错误/恢复命令），critical 标红（`pc.red`），非 critical 标黄（`pc.yellow`）。无失败打印 `pc.green('全部成功')`。

### 7.2 `lib/confirm.ts`
- [ ] `confirmOrYes(msg, ctx)`: ctx.yes=true → log + return true；否则 `p.confirm()`，`p.isCancel` → `p.cancel` + `process.exit(0)`。

### 7.3 单测 `test/failure.test.ts`
- [ ] `FailureList.add({critical:true})` 后 `hasCritical()` === true。
- [ ] `printSummary` 输出格式（snapshot 或字符串匹配）。

### 7.4 验证
- [ ] `pnpm test:run` 全绿。

---

## 阶段 8：nvm 迁移（`lib/nvm.ts`）

**目标**：枚举 nvm 版本+全局包、生成迁移计划、执行迁移。

### 8.1 实现
- [ ] `detectNvm()`: 返回 `{ exists, dir }`。
- [ ] `enumerateNvmVersions(dir)`:
  - 读 `dir/versions/node/*` 目录名。
  - 对每个版本调 `dir/versions/node/<v>/bin/npm ls -g --depth=0 --json`（绝对路径，避 PATH 污染）。
  - 解析 JSON，过滤 npm/corepack/pnpm 自身。
  - 读 `dir/alias/default` 拿默认版本。
- [ ] `buildMigrationPlan(versions)`: 汇总 totalPackages + estimatedSeconds。
- [ ] `executeMigration(plan, ctx)`:
  - 对每个 version: `~/.fnm/bin/fnm install <v>`。
  - 对每个 pkg: `~/.fnm/bin/fnm exec --using=<v> npm i -g <name@version>`。
  - 单包失败 → `FailureList.add({ critical: false, recoverCmd })`。
  - `~/.fnm/bin/fnm default <plan.defaultVersion>`。

### 8.2 单测 `test/nvm.test.ts`
- [ ] 提供 fixture 目录（mock `versions/node/v18.20.0`、`v20.15.0` + 各自 `bin/npm` 脚本输出固定 JSON）。
- [ ] `enumerateNvmVersions` 返回正确版本+包列表。
- [ ] `buildMigrationPlan` 计算 totalPackages/estimatedSeconds 正确。
- [ ] mock `run` 返回值，测 `executeMigration` 失败进 FailureList。

### 8.3 验证
- [ ] `pnpm test:run` 全绿。

---

## 阶段 9：子命令实现

**目标**：5 个子命令文件，各自 citty `defineCommand`。

### 9.1 `commands/bun.ts`
- [ ] 算法骨架（design §3）。
- [ ] postConfigure: `writeShellConfig({ tool: 'bun' })`（追加 bun PATH 块）。
- [ ] 导出 `bun = defineCommand({ meta, args, run })`。

### 9.2 `commands/fnm.ts`（最复杂）
- [ ] 算法骨架 + design §5 完整流程。
- [ ] install 后 preferred 动态记录。
- [ ] nvm 探测 + 迁移 + 删 $NVM_DIR。
- [ ] shell 注入 fnm env 块 + 删 nvm 行。
- [ ] `fnm default` 对齐。

### 9.3 `commands/corepack.ts`
- [ ] 前置校验 detect(node) + detect(bun)（缺失 abort）。
- [ ] node-bundled 时先 `corepack disable`。
- [ ] `bun add -g corepack` + `corepack prepare pnpm@latest --activate`。

### 9.4 `commands/nrm.ts`
- [ ] 前置校验 detect(bun)。
- [ ] `bun add -g nrm` + `nrm add npmmirror` + `nrm use npmmirror`。

### 9.5 `commands/all.ts`
- [ ] 顺序调 bun → fnm → corepack → nrm。
- [ ] critical 失败 abort 整个 all。
- [ ] 非critical 累积，最终汇总。

### 9.6 验证
- [ ] `pnpm typecheck` 通过。
- [ ] 各子命令 `--help` 正常。

---

## 阶段 10：入口注册与全局 flags

### 10.1 `src/index.ts`
- [ ] `defineCommand` 主命令：meta、args（yes/registry/verbose）、subCommands 注册。
- [ ] 无子命令 → 打印 help（citty 默认行为或手动 `console.error` + exit 1）。
- [ ] shebang 保留。

### 10.2 验证
- [ ] `pnpm build` 生成 `dist/index.mjs`。
- [ ] `node dist/index.mjs --help` 列出 5 子命令。
- [ ] `node dist/index.mjs bun --help` 显示 bun 子命令帮助。

---

## 阶段 11：端到端手动验证（测试机）

**目标**：在干净 macOS/Linux 测试机上验证全流程（不进 CI，人工）。

- [ ] `node dist/index.mjs bun --yes` → bun 装到 `~/.bun/bin/bun`，`bun --version` 正常。
- [ ] `node dist/index.mjs fnm --yes`（无 nvm 场景）→ fnm 装好，shell 块写入，无 nvm 迁移。
- [ ] 准备有 nvm + 多版本 + 全局包的测试机 → `node dist/index.mjs fnm --yes` → 全量迁移，`fnm list` 与原 nvm 一致，`$NVM_DIR` 已删。
- [ ] `node dist/index.mjs corepack --yes` → corepack 由 bun 装，`corepack --version` 正常，`pnpm --version` 正常。
- [ ] `node dist/index.mjs nrm --yes` → nrm 装，`nrm ls` 显示 npmmirror 为当前源。
- [ ] `node dist/index.mjs all --yes` → 全流程串跑。
- [ ] 幂等：重复跑 `all --yes` 不报错、不重复安装。
- [ ] rcfile 检查：标记块存在，nvm 行已删（有 nvm 场景）。
- [ ] 收尾体检：`which node/bun/fnm/corepack/nrm` + `node --version` + `fnm list`。

---

## 阶段 12：spec 更新与收尾

### 12.1 更新 `.trellis/spec/backend/`
- [ ] `directory-structure.md` 更新模块布局（commands/ + lib/ + types.ts + constants.ts）。
- [ ] `error-handling.md` 补充 RunError / FailureList / critical abort 模式。
- [ ] `logging-guidelines.md` 补充 verbose 模式 + 失败清单打印规范。
- [ ] 新增 `subcommand-contract.md`（子命令统一算法骨架 + ctx 传递）。

### 12.2 质量门禁
- [ ] `pnpm typecheck` 零错误。
- [ ] `pnpm lint:fix` 零错误。
- [ ] `pnpm test:run` 全绿。
- [ ] `pnpm build` 产物可执行。

### 12.3 AGENTS.md
- [ ] 更新"模块组织"段落，反映 commands/lib 拆分。

---

## 风险点与回滚

| 风险 | 触发阶段 | 回滚 |
|---|---|---|
| lib/run.ts 设计不当导致后续全返工 | 阶段 2 | 阶段 2 完成后先在阶段 4/5 小规模试用，不顺则重构 run.ts 再继续 |
| shell.ts 标记块/nvm 行正则覆盖不全 | 阶段 5 | 单测 fixture 多准备几组真实 .zshrc 样本（含 oh-my-zsh、powerlevel10k 等） |
| nvm `npm ls -g --json` 输出格式跨版本差异 | 阶段 8 | fixture 用 nvm v18/v20/v22 各一份真实输出 |
| 端到端测试机环境污染 | 阶段 11 | 用 Docker 容器或独立 VM，不碰开发机 |
| tsdown bundle 某些 Node 内置 API 被错误处理 | 阶段 10 | `tsdown.config.ts` 确认 platform=node，externals 仅含已确认的 |

---

## 实施顺序总览（依赖图）

```
阶段0 (清退) 
  → 阶段1 (types/constants) 
  → 阶段2 (run) 
  → 阶段3 (network) ──┐
  → 阶段4 (detect) ───┤
  → 阶段5 (shell) ────┤
  → 阶段6 (uninstall/install) ← 依赖 3/4/5
  → 阶段7 (failure/confirm) ← 独立，可并行
  → 阶段8 (nvm) ← 依赖 2/4
  → 阶段9 (commands/*) ← 依赖 1-8
  → 阶段10 (index 注册) ← 依赖 9
  → 阶段11 (E2E)
  → 阶段12 (spec/收尾)
```
