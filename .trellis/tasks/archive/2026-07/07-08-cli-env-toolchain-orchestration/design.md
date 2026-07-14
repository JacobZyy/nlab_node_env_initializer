# Design: CLI 环境初始化工具增强

> 技术设计。需求见 `prd.md`，执行计划见 `implement.md`。

---

## 1. 架构总览

### 1.1 模块布局

现状 `src/index.ts` 是单文件脚手架骨架，与新目标完全无关。本任务重建为多模块结构（spec 允许"超 ~300 行或 3+ 关注点时拆 `src/` 子模块"，本任务 4 子命令 + 共享逻辑远超阈值）。

```
src/
├── index.ts                # 入口：citty main + subCommands 注册，全局 flags
├── constants.ts            # REGISTRIES / PATHS / MARKERS / 安装方法枚举 / 平台元数据
├── types.ts                # 共享类型（DetectionResult / MigrationPlan / FailureEntry 等）
├── commands/
│   ├── bun.ts              # `bun` 子命令
│   ├── fnm.ts              # `fnm` 子命令（最重：含 nvm 全量迁移）
│   ├── corepack.ts         # `corepack` 子命令
│   ├── nrm.ts              # `nrm` 子命令
│   └── all.ts              # `all` 子命令（依赖顺序编排）
└── lib/
    ├── detect.ts           # 工具探测（存在性 + 安装途径）
    ├── uninstall.ts        # 按途径卸载（brew/cargo/npm-global/binary-rm）
    ├── install.ts          # 按途径安装（下二进制/bun-add/brew/cargo）
    ├── shell.ts            # shell 配置写入（标记块/删 nvm 行/原子写）
    ├── network.ts          # npmmirror 下载 + ghproxy 兜底 + 解压
    ├── nvm.ts              # nvm 专属：枚举版本/读全局包/生成迁移计划
    ├── confirm.ts          # @clack/prompts confirm 包装 + --yes 短路
    ├── failure.ts          # FailureList 数据结构 + 汇总打印
    └── run.ts              # child_process 包装（zero-dep，捕获 stdout/stderr/exitcode）
```

### 1.2 依赖与约束

- **运行时零依赖**（tsdown bundle 策略不变）。所有"看似需要库"的能力用 Node 内置或 shell out：
  - 进程执行：`node:child_process` 的 `spawnSync` / `execFileSync`
  - HTTP 下载：Node 22+ 全局 `fetch`（流式）
  - zip/tar 解压：shell out 到系统 `unzip` / `tar`（macOS/Linux 均自带）
  - 文件操作：`node:fs/promises`、`node:os`
- **ESM-only / strict / verbatimModuleSyntax**（不变）。
- 新增可 bundle 的运行时依赖（目前预计无，全用内置）须同步 `tsdown.config.ts` 的 `deps.onlyBundle`。

### 1.3 入口与全局 flags

```typescript
// src/index.ts
const main = defineCommand({
  meta: { name: 'nlab-node-env-init', version: '...' },
  args: {
    yes: { type: 'boolean', alias: ['y'], default: false, description: '跳过所有 confirm，按推荐策略执行' },
    registry: { type: 'string', description: '覆盖默认 npmmirror 下载源' },
    verbose: { type: 'boolean', alias: ['v'], default: false, description: '打印执行的命令' },
  },
  subCommands: { bun, fnm, corepack, nrm, all },
})
```

- 子命令继承全局 flags（citty 行为）。
- 不带子命令直接跑 → 打印 help，提示选子命令（不再做"项目名脚手架"）。

---

## 2. 共享类型契约

```typescript
// src/types.ts

/** 安装途径枚举 */
type InstallMethod = 'brew' | 'cargo' | 'npm-global' | 'bun-global' | 'binary' | 'node-bundled' | 'nvm'

/** 单工具探测结果 */
interface DetectionResult {
  tool: 'bun' | 'fnm' | 'corepack' | 'nrm' | 'nvm' | 'node'
  exists: boolean
  method?: InstallMethod          // exists=true 时必填
  path?: string                   // 二进制路径
  version?: string
  preferred: InstallMethod        // 本 CLI 认定的首选途径
  needsReplace: boolean           // exists && method !== preferred
}

/** 全局包（nvm/fnm 通用） */
interface GlobalPkg { name: string, version: string }

/** nvm 单版本快照 */
interface NvmVersion {
  version: string                 // 'v18.20.0'
  path: string                    // $NVM_DIR/versions/node/v18.20.0
  globalPackages: GlobalPkg[]     // 排除 npm 自身
  isDefault: boolean
}

/** 迁移计划（fnm 子命令） */
interface MigrationPlan {
  versions: NvmVersion[]
  defaultVersion: string
  totalPackages: number
  estimatedSeconds: number        // 粗估：版本数*10s + 包数*5s
}

/** 失败清单条目 */
interface FailureEntry {
  step: string                    // 'uninstall brew bun' | 'migrate ts-node@10.9.2@v18'
  target: string                  // 'bun' | 'ts-node@10.9.2'
  error: string
  recoverCmd?: string             // 建议手动恢复命令
  critical: boolean               // true=触发 abort
}

/** 子命令统一返回 */
interface CommandResult {
  ok: boolean                     // 是否无 critical 失败
  completed: string[]             // 已完成步骤描述
  failures: FailureEntry[]
}
```

---

## 3. 子命令统一算法

每个工具子命令（bun/fnm/corepack/nrm）遵循同一骨架，差异在 `detect/install/uninstall/postConfigure` 的具体实现：

```
1. ctx = { yes, registry, verbose }
2. result = detect(tool)                    // lib/detect.ts
3. log 探测结果
4. if result.needsReplace:
     confirmOrYes("将替换 <method> 装的 <tool> 为 <preferred>")   // lib/confirm.ts
     uninstall(result.method, tool)         // lib/uninstall.ts  [critical 失败→abort]
   elif result.exists:
     log "<tool> 已通过首选途径安装，跳过"
     → return ok
   else:
     log "<tool> 未安装，直接安装"
5. install(tool, preferred, ctx)            // lib/install.ts   [critical 失败→abort]
6. verify(tool)                             // 重新 detect，确认 method==preferred
7. postConfigure(tool, ctx)                 // 工具特定：bun 写 PATH / fnm 注入 env+迁移nvm / corepack prepare pnpm / nrm 设默认源
8. printFailureSummary(failures)            // lib/failure.ts
9. return { ok, completed, failures }
```

`fnm` 子命令额外在 step 7 前插入 **nvm 探测 + 迁移** 流程（见 §5）。

---

## 4. 模块设计

### 4.1 `lib/detect.ts` — 探测

**职责**：对每个工具返回 `DetectionResult`。

**探测矩阵**（按优先级尝试，首个命中即返回 method）：

| 工具 | brew | cargo | npm-global | bun-global | binary(用户态) | node-bundled | nvm |
|---|---|---|---|---|---|---|---|
| bun | `brew list --versions bun` | `~/.cargo/bin/bun` | npm prefix 下 | — | `~/.bun/bin/bun` | — | — |
| fnm | `brew list --versions fnm` | `~/.cargo/bin/fnm` | npm prefix 下 | — | `~/.fnm/bin/fnm` | — | — |
| corepack | — | — | npm prefix 下 | bun global bin 下 | — | `$NODE_HOME/bin/corepack`（与 node 同目录） | — |
| nrm | — | — | npm prefix 下 | bun global bin 下 | — | — | — |
| nvm | — | — | — | — | — | — | `$NVM_DIR` 存在 或 `declare -F nvm` |
| node | — | — | — | — | — | — | fnm/nvm 管理下；`which node` |

**关键实现**：
- `which <tool>` 拿到二进制路径，再反推 method：
  - 路径含 `/homebrew/` 或 `/opt/homebrew/` → brew
  - 路径含 `/.cargo/bin/` → cargo
  - 路径含 `/.bun/bin/` 或 bun 全局 bin → bun-global
  - 路径含 npm global prefix → npm-global
  - 路径与 node 同目录 → node-bundled
  - 路径含 `/.fnm/` → binary
- `--version` 拿版本号（每个工具 flag 不同：`bun --version` / `fnm --version` / `corepack --version` / `nrm --version` / `nvm --version`）。
- nvm 探测不靠 `which`（nvm 是 shell 函数），靠 `$NVM_DIR` 目录存在 + 里面 `versions/node/` 非空。

### 4.2 `lib/install.ts` — 安装

**bun**（preferred=binary）：
```
1. os/arch 探测：darwin-arm64 / darwin-x64 / linux-x64 / linux-arm64
2. url = `${registry || NPM_MIRROR}/-/binary/bun/latest/bun-${os}-${arch}.zip`
   NPM_MIRROR = 'https://registry.npmmirror.com'
3. downloadBinary(url, tmpFile)            // fetch streaming + 进度
4. unzip(tmpFile, ~/.bun/bin)              // shell out 'unzip -o'
5. chmod +x ~/.bun/bin/bun
```

**fnm**（preferred 链：brew → cargo → ghproxy-binary）：
```
1. if brew 存在 → brew install fnm   (前置：确保 brew 配了 USTC mirror；未配则提示用户先配，或自动写 ~/.homebrew 镜像 env)
2. elif cargo 存在 → cargo install fnm   (前置：~/.cargo/config.toml 写 USTC crates 镜像)
3. else → ghproxy 下载 GitHub Release 二进制：
   url = `https://ghproxy.com/https://github.com/Schniz/fnm/releases/latest/download/fnm-${os}.zip`
   unzip 到 ~/.fnm/bin
```
- 三选一，选定后记录所用 method 到 DetectionResult.preferred（动态：brew 装的 preferred=brew，不是 binary）。
- **取舍**：fnm 的 preferred 不固定为 binary，因为团队 brew 用户多，brew 升级最顺。这与 bun/corepack/nrm 的固定 preferred 不同，需在 detect 时把"用户机器实际选定的安装途径"作为 preferred 基准。

**corepack**（preferred=bun-global）：
```
1. 前置校验：detect(node).exists，否则 abort "请先运行 nlab-node-env-init fnm"
2. 前置校验：detect(bun).exists 且 method==binary，否则 abort "请先运行 nlab-node-env-init bun"
3. bun add -g corepack   (bun 的 registry 已配 npmmirror)
4. corepack prepare pnpm@latest --activate
```

**nrm**（preferred=bun-global）：
```
1. 前置校验：detect(bun).exists 且 method==binary
2. bun add -g nrm
3. nrm add npmmirror https://registry.npmmirror.com   (若已存在跳过)
4. nrm use npmmirror
```

### 4.3 `lib/uninstall.ts` — 卸载（按 method 分派）

```
brew    → brew uninstall <tool>
cargo   → cargo uninstall <tool>
npm-glob→ npm rm -g <tool>   (用原 nvm 版本的 npm，或当前 PATH npm)
bun-glob→ bun rm -g <tool>
binary  → rm -f ~/.<tool>/bin/<tool>   (bun: ~/.bun/bin/bun, fnm: ~/.fnm/bin/fnm)
node-bundled (仅 corepack) → corepack disable + 标记 PATH 处理（见 §6.3）
nvm      → rm -rf $NVM_DIR   (仅 fnm 子命令迁移后调用)
```
- **不清** `~/.bun`、`~/.nrm`、`~/.npm` 等运行时数据目录（新旧共用）。
- 卸载失败 → FailureEntry(critical=true) → abort。

### 4.4 `lib/shell.ts` — shell 配置写入（彻底模式）

**API**：
```typescript
detectShell(): 'zsh' | 'bash' | 'fish'
getRcFiles(shell): string[]                          // 可能多个（zsh: ~/.zshrc; fish: ~/.config/fish/config.fish）
writeShellBlock(opts: { tool, shell, rcfile, content }): void   // 原子写 + 标记块幂等
removeNvmLines(rcfile): number                       // 返回删除行数
buildSnippet(tool, shell): string                    // 按 shell 生成 PATH/env 片段
```

**标记块格式**：
```bash
# >>> nlab-node-env-init bun >>>
export PATH="$HOME/.bun/bin:$PATH"
# <<< nlab-node-env-init bun <<<
```

**幂等**：`findMarkerBlock(rcfile, tool)` 找到起始/结束标记 → 跳过（**不删不覆盖**，保护用户块内改动）。

**nvm 行删除**（正则，覆盖常见变体）：
```
^\s*export\s+NVM_DIR=.*$
^\s*\[\s*-s\s+"\$NVM_DIR/[^"]+"\s*\]\s*&&\s*\\?\.\s*".*"$   (匹配 nvm.sh / bash_completion)
^\s*source\s+"\$NVM_DIR/.*"$
```
- 逐行 filter，匹配即删。删完记录删除行数，日志输出。

**原子写**：
```
1. content = 读原 rcfile（不存在则空串）→ apply 删 nvm 行 → append 标记块
2. 写 tmpFile = rcfile + '.nlab-tmp-' + pid
3. fs.renameSync(tmpFile, rcfile)   // POSIX 原子
```
- **不备份**（prd 决议）。原子 rename 保证不半写损坏。

**confirm**：非 `--yes` 模式，写前 `p.confirm()` 展示 rcfile 路径 + 将追加的 content + 将删的 nvm 行数。

### 4.5 `lib/network.ts` — 下载与解压

```typescript
NPM_MIRROR = 'https://registry.npmmirror.com'
GHPROXY = 'https://ghproxy.com'

downloadBinary(url: string, dest: string, opts?: { timeout?: number }): Promise<void>
  // fetch 流式 + Content-Length 进度条（@clack/prompts 的 spinner/log）
  // 失败重试 1 次

extractZip(file: string, dir: string): void     // spawnSync('unzip', ['-o', file, '-d', dir])
extractTarGz(file: string, dir: string): void   // spawnSync('tar', ['-xzf', file, '-C', dir])

withGhproxy(url: string): string                // 给 GitHub URL 前缀加 ghproxy
```

**镜像 URL 构造**：
- bun: `${NPM_MIRROR}/-/binary/bun/latest/bun-${os}-${arch}.zip`
- fnm 兜底: `${GHPROXY}/https://github.com/Schniz/fnm/releases/latest/download/fnm-${os}.zip`
- corepack/nrm: 走 bun 全局，bun 的 registry 在 install bun 时已写入 `~/.bunfig.toml` 配 npmmirror

### 4.6 `lib/nvm.ts` — nvm 枚举与迁移计划

```typescript
detectNvm(): { exists: boolean, dir?: string }
enumerateNvmVersions(dir: string): NvmVersion[]
  // 读 $dir/versions/node/* 目录名 → 版本号
  // 对每个版本：<version>/bin/npm ls -g --depth=0 --json → 解析 globalPackages
  // 排除 'npm'、'corepack'（corepack 由本 CLI 另装）、'pnpm'（同）
  // 默认版本：读 $dir/alias/default 文件内容
buildMigrationPlan(versions): MigrationPlan
  // totalPackages = sum(versions[].globalPackages.length)
  // estimatedSeconds = versions.length * 10 + totalPackages * 5
executeMigration(plan, ctx): FailureEntry[]
  // 对每个 version: fnm install <v>
  //   对每个 pkg: fnm exec --using=<v> npm i -g <name@version>
  //   单包失败 → FailureEntry(critical=false, recoverCmd=`fnm exec --using=<v> npm i -g <name@version>`)
  // fnm default <plan.defaultVersion>
```

**关键点**：
- 读全局包用**绝对路径**调该版本的 npm（`$NVM_DIR/versions/node/<v>/bin/npm`），不靠 PATH（避免污染当前 shell）。
- `npm ls -g --depth=0 --json` 输出含 `dependencies`，过滤掉 linked/npm 自身。
- 迁移命令同样用绝对路径 fnm：`~/.fnm/bin/fnm exec --using=<v> ...`（迁移早期 fnm 可能不在 PATH）。

### 4.7 `lib/failure.ts` — 失败清单

```typescript
class FailureList {
  add(entry: FailureEntry): void
  hasCritical(): boolean
  printSummary(): void    // 表格：步骤 / 目标 / 错误 / 恢复命令；critical 标红
}
```
- 子命令结束前无论 ok 与否都调用 `printSummary()`（无失败则打印"全部成功"）。
- critical 失败时打印"已完成步骤"清单，方便重跑续作。

### 4.8 `lib/confirm.ts` — 确认包装

```typescript
async function confirmOrYes(msg: string, ctx: { yes: boolean }): Promise<boolean>
  // ctx.yes=true → 直接 log "自动确认(--yes)" + return true
  // 否则 p.confirm()，isCancel → cancel + process.exit(0)
```

### 4.9 `lib/run.ts` — 进程执行

```typescript
interface RunResult { stdout: string, stderr: string, exitCode: number }
function run(cmd: string, args: string[], opts?: { cwd?, env?, verbose?, timeout? }): RunResult
  // spawnSync，非零退出抛 RunError(cmd, args, stdout, stderr, exitCode)
  // verbose=true 时 consola.info 打印完整命令
```
- 所有 shell 调用走这里，统一错误捕获 + verbose 日志。

---

## 5. `fnm` 子命令完整流程（最复杂）

```
1. detect(fnm) → result
2. if result.needsReplace → confirm + uninstall(old method)
3. install(fnm, preferred=动态 brew|cargo|ghproxy)
4. verify(fnm)
5. shell 注入 fnm env（标记块）+ confirm
6. detect(nvm):
     if nvm.exists:
       a. enumerateNvmVersions → buildMigrationPlan
       b. confirm 一次性（展示 N 版本/M 包/预计耗时/nvm 将被删）  // 非 --yes
       c. executeMigration  → 失败进 FailureList(critical=false)
       d. 删 rcfile nvm init 行（shell.ts.removeNvmLines）
       e. rm -rf $NVM_DIR   [critical 失败→abort，但迁移失败不阻塞此步]
     else:
       log "未检测到 nvm，跳过迁移"
7. fnm default <plan.defaultVersion>   (有迁移时)
8. printFailureSummary
9. return { ok: !hasCritical, ... }
```

- **顺序保证**：先装 fnm → 注入 shell → 再迁移（迁移要用 fnm exec）。
- **nvm 删除**：迁移失败也删（prd 决议：彻底迁移，失败包从 registry 重装）。

---

## 6. 关键兼容性与取舍

### 6.1 fnm preferred 动态化 vs 固定

prd 原写 fnm preferred=binary，但实际团队 brew 多。**修正**：fnm 的 preferred 在 **install 时动态决定**（brew 可用→brew；否则 cargo；否则 ghproxy-binary）。detect 时把"用户机器实际选定的途径"作为基准，重跑时若途径一致则跳过。

代价：fnm 子命令的 detect/install 比 bun/corepack/nrm 多一层"机器能力探测"。可接受。

### 6.2 node-bundled corepack 冲突

用户 node<25 时，node 自带 corepack。bun 装 corepack 后 PATH 里有俩：
- node 自带：`$NODE_HOME/bin/corepack`
- bun 装的：`~/.bun/bin/corepack`

**处理**：
- install corepack 时若 detect 到 node-bundled → 先 `corepack disable`（移除 node 自带的 shim），再 bun add -g corepack。
- bun 全局 bin 在 PATH 末尾追加（R6 shell 块），保证 bun 装的优先。

### 6.3 PATH 顺序冲突

多工具都写 PATH：
- bun 块：`export PATH="$HOME/.bun/bin:$PATH"`
- fnm 块：`eval "$(fnm env)"`（fnm 会把自己的 node 注入 PATH 前面）

**顺序**：标记块按"bun → fnm"顺序追加。但 fnm env 是 `eval`，运行时动态注入，**实际 node 来源由 fnm 决定**。bun 全局包 bin（corepack/nrm）在 `~/.bun/bin`，需保证 fnm 注入的 node PATH 不覆盖 `~/.bun/bin`。

**验证点**：迁移完成后打印 `which node`、`which bun`、`which corepack`、`which nrm`、`node --version`、`fnm list` 让用户确认。若 `which corepack` 指向 node-bundled 而非 bun，提示用户重开终端或手动 source rcfile。

### 6.4 中国内地网络的 brew/cargo 镜像前置

fnm 走 brew/cargo 时，前置需镜像：
- brew：检测 `HOMEBREW_BREW_GIT_REMOTE` / `HOMEBREW_CORE_GIT_REMOTE` 是否指向 USTC/清华；未配则**提示**用户先配（不自动改 brew 全局配置——超出本 CLI 边界）。或回落到 cargo/ghproxy。
- cargo：检测 `~/.cargo/config.toml` 有无 `[source.ustc]`；未配则**自动写**（cargo 配置是用户态，影响面小）。

**取舍**：brew 全局镜像配置改 `$HOME/.zshrc`/`~/.homebrew` 影响大，本 CLI 不碰，只提示。cargo 配置文件小、作用域窄，自动写。

### 6.5 `all` 子命令编排

```
all → 顺序：bun → fnm → corepack → nrm
每步失败处理：
  - critical 失败 → abort 整个 all，打印"卡在 <tool> 步骤"
  - 非critical 失败 → 继续，最终汇总
前置依赖由各子命令自检（corepack 自检 node/bun，不靠 all 编排保证）
```

---

## 7. 测试策略

### 7.1 单测优先（纯函数）

| 模块 | 可单测的纯函数 |
|---|---|
| `lib/network.ts` | `withGhproxy(url)` URL 构造 |
| `lib/shell.ts` | `detectShell()` mock `$SHELL`、`buildSnippet(tool, shell)`、`findMarkerBlock(content, tool)`、`removeNvmLines(content)` 行过滤 |
| `lib/nvm.ts` | `enumerateNvmVersions` 用 fixture 目录、`buildMigrationPlan` 用 mock NvmVersion[]、解析 `npm ls -g --json` 输出 |
| `lib/failure.ts` | `FailureList.add`/`hasCritical`/`printSummary` 格式 |
| `lib/detect.ts` | 反推 method 的路径解析（mock `which` 返回值） |

### 7.2 集成测（mock 外部）

- `run(cmd)` 注入点：测试时替换为返回固定 stdout 的 mock。
- 文件系统：用 `tmpdir` 隔离，测 shell.ts 写入/删除/nvm 行清理。

### 7.3 不测的

- 真实网络下载（CI 不稳）。
- 真实 brew/cargo/npm 调用（破坏测试机环境）。

---

## 8. 风险与回滚

| 风险 | 缓解 |
|---|---|
| rcfile 写坏导致用户 shell 失效 | 原子 rename（虽不备份，rename 保证不半写）；写入前 confirm 展示内容 |
| nvm 迁移删 $NVM_DIR 后某包永久丢 | 失败清单附 `fnm exec --using=<v> npm i -g <pkg>` 恢复命令，源是公网 npmmirror |
| npmmirror 二进制路径变了（bun/fnm 改 release 命名） | URL 构造集中在 constants，单点改；探测失败时打印原始 URL 便于排查 |
| 用户 PATH 顺序异常导致 `which corepack` 错 | 收尾打印 `which <tool>` 体检，提示重开终端 |
| fnm brew 镜像没配导致 brew install 卡死 | brew 步骤加 timeout（如 60s），超时回落 cargo/ghproxy |

---

## 9. 待 implement.md 细化的点

- 各子命令文件的具体函数签名与导出形态。
- implement.jsonl 是否需要引入 spec 引用（本任务主要是新代码，spec 引用少）。
- 分阶段实施顺序（建议：types/constants → lib/run → lib/network → lib/detect → lib/shell → commands/bun → commands/fnm(+nvm) → commands/corepack → commands/nrm → commands/all → index 注册）。
