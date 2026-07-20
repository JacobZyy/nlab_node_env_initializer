# Scenario: Interactive Rust Toolchain Convergence

## 1. Scope / Trigger

适用于 root CLI、Vite+ bootstrap、nvm/fnm 精确执行、nrm、global migration、shell mutation、provider cleanup 或 hosted installer 的变更。它们跨越命令、环境、文件与破坏性操作，必须遵循本契约。

## 2. Signatures

```text
nlab-node-env-init
nlab-node-env-init zz
nlab-node-env-init --help|-h
nlab-node-env-init --version|-V
```

```rust
trait Runner { fn run(&self, spec: &CommandSpec) -> Result<CommandResult>; }

struct CommandSpec {
  program: PathBuf,
  args: Vec<OsString>,
  cwd: Option<PathBuf>,
  env: BTreeMap<OsString, OsString>,
  remove_env: BTreeSet<OsString>,
  output: Capture | Inherit,
}
```

`packages/cli/install.sh` 在源码旁执行时构建 Rust binary；hosted 版本下载：

```text
<base>/<version>/nlab-node-env-init-<darwin|linux>-<arm64|x86_64>.tar.gz
<archive>.sha256
```

hosted installer 由 Node assembler 从 `packages/docs/release/install.sh.in` 渲染，并同字节写入 `dist/webserver/install.sh`、`dist/static/install.sh`；version 来自 `packages/cli/Cargo.toml`，platform list 来自根 `release/<version>` 的已校验 staging。默认 release base 固定指向 GitLab `master/release`，运行时可覆盖。Node build 不得编译 Rust 或复制 archive 到 `dist`。

## 3. Contracts

- 仅交互运行；mode/manager 或项目版本不能由 flags 推断。argv 只接受无参数根流程、exact `zz`、help/version；其余位置参数、额外参数及业务 flags 均为 usage error。
- 首次确认前零 mutation。第二次确认基于 fresh cleanup facts；拒绝时保留新环境与旧环境，exit `1`。
- 标准 proxy 键仅能以 subprocess env overlay 继承：`HTTP(S)_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写形式。
- 固定 Node mirror：`https://npmmirror.com/mirrors/node/`；npm registry：`https://registry.npmmirror.com/`。
- Vite+ installer、shim、global install、pnpm fixture 均显式传 `VP_NODE_DIST_MIRROR`、`NPM_CONFIG_REGISTRY`、`npm_config_registry`，不能等待后续 nrm 配置。
- Vite+ installer 的系统 `curl` 使用有限 `--retry 3 --retry-all-errors`，覆盖 TLS/connect 瞬断；不得禁用 TLS 校验、无限重试或猜测本地代理。
- nrm 配置只修复/新增 `zz=https://rcnpm.zhuanspirit.com/`，移除 custom taobao 覆盖并 `nrm use taobao`；禁止 `nrm add taobao`。
- 保守：两阶段（pairs -> provider cleanup）；任一 pair 失败停止 cleanup。Node 14/16 npm-global；20+ 需 `pnpm` 与 `pnpx` 同属目标 Corepack 才使用 Corepack。
- 保守：首次计划须声明 shell hook；pairs 全成功后，为已安装/当前 zsh、Fish、bash 写所选 manager 的 `.nvmrc` 自动切换 managed block。fnm 使用 `--use-on-cd`；nvm zsh/bash 调 `nvm use --silent`，Fish 优先调用已有 nvm function，否则只切换至 nvm root 内已安装 runtime。写入须保持幂等、原子与 concurrent/symlink guard，切换 manager 时替换旧 block；aggressive cleanup 必须移除该 block。
- 激进：install -> configure -> Vite+ globals -> cleanup。globals 至多一条 `vp install -g <all specs>`，无论 bulk status 都恰好一次 `vp list -g --json`；missing/mismatch/unscheduled 均 failed，不能 retry。
- cleanup target 必须来自当前 fresh fact，且通过 HOME/no-symlink/canonical/kind-marker 校验。HOME 外公式只 `brew uninstall`，Cargo fnm 只 `cargo uninstall fnm`。
- `FNM_MULTISHELL_PATH` 先归一至 basename 为 `fnm_multishells` 的祖先根；session 子目录不得独立成为 recursive-delete target。
- PNPM_HOME 只删除 verified global 数据及 `pnpm/pnpx/pn/pnx` launcher；`store`/cache 明确保留且不算 partial，其他未知内容保留并算 partial。
- Fish shell cleanup 不得逐行删除 block header 后遗留 `end`；header 命中 nvm/fnm/PNPM_HOME 时按嵌套深度删除完整 block，manual fixture 重写须经 `fish -n` staged validation 后才替换原文件。
- shell 配置不以当前 `$SHELL` 为唯一目标：zsh 可用时，Fish 启动的激进流程亦须配置 `${ZDOTDIR:-$HOME}/.zshenv`，供 AI/非交互 zsh 载入 Vite+；Fish 以 `conf.d/vite-plus.fish` 为 canonical target。
- configure 与 cleanup 共用同一 shell target plan。zsh/Fish 启动链仅保留 canonical CLI managed block；上游 `# Vite+ bin (https://viteplus.dev)` snippet 与非 canonical 旧 block 必须移除。`ZDOTDIR` 仅接受 HOME 内绝对路径，否则在 shell mutation 前失败。
- reference 候选必须关联 fresh cleanup exact path/provider；逐项仅展示 `Affected`/`Uncertain`，URL、lockfile、dependency metadata、注释与扫描进程自身过滤。

项目 `zz` workflow 另须满足：

- 仅操作 canonical 当前项目根；CLI 直接 mutation 限于 `.nvmrc`、`.node-version`、`package.json` 三个固定 child。读取、JSON/exact-semver、文件类型、链接目标与并发 guard 全部在首次 mutation 前完成。
- `ProjectSnapshot` 不得持有 Vite+ 或上次 mode。选择 exact Node/pnpm 后，在无项目声明的 TempDir fresh 探测执行器：canonical Vite+ 须可执行且 `vp --version` 成功；nvm/fnm 须经 exact manager command 分别读回目标 Node 与 pnpm。唯一候选自动采用，多候选交互选择，无候选在项目 mutation 前失败；不得用 ambient `node`/`pnpm` 推断能力。
- `.node-version` 只收敛为指向 `.nvmrc` 的相对 symlink；文件写入采用同目录原子替换并保留权限。用户拒绝项目 preview 时 exit `0` 且零 mutation。
- `package.json#packageManager` 写 exact `pnpm@<version>`；Node/pnpm 推荐值复用 `model.rs` 的固定矩阵，不在项目模块复制版本常量。
- 安装、approval 与 frozen 复验均通过 `Runner`，cwd 固定为项目根并继承 TTY；Vite+ 走 `vp install` / `vp pm approve-builds`，nvm/fnm 经所选 exact runtime 直调 `pnpm install` / `pnpm approve-builds`。不得拼接 shell command，也不得读取 registry auth config 作为能力探测。
- pnpm 7/9 不执行 `approve-builds`；pnpm 10 中 `<10.1.0`（含 prerelease）在 mutation 前拒绝；pnpm 10.1+ 先保留 pending builds，再由本地 TTY 逐项执行 `approve-builds`，最后 frozen install 复验。禁止默认传 `--all` 或写 `dangerouslyAllowAllBuilds`。
- package manager 生成的 policy、lockfile 与本地依赖目录不属于 CLI 可回滚文件；命令失败时停止后续步骤，按事实报告已写声明与未完成动作。

## 4. Validation & Error Matrix

| 条件 | 结果 |
| --- | --- |
| unsupported OS/arch | mutation 前失败 |
| 除 exact `zz` 外的位置参数、额外参数或业务 flag | usage 2，零 mutation |
| root 或 `zz` 无 TTY | business exit 1，零 mutation |
| `zz` JSON/semver/目标类型或链接不安全 | mutation 前失败 |
| `zz` 选择 pnpm 10 `<10.1.0` | mutation 前失败 |
| `zz` 无 Vite+ 且 nvm/fnm 均不提供所选 exact pair | mutation 前失败，并提示先初始化机器或补齐 pair |
| `zz` 同时发现多个可用执行器 | 首次 mutation 前交互选择；不从上次 mode 或 PATH 猜测 |
| `zz` 首次 preview 被拒绝 | exit 0，零 mutation |
| `zz` install/approval/frozen verify 失败 | 停止后续步骤，报告 declarations 与 package-manager partial |
| conservative curl mirror/registry preflight 失败 | pair 安装前失败，无 cleanup |
| nvm/fnm exact command 失败 | 停止剩余 pairs 与 cleanup |
| Vite+ installer/default/runtime/nrm 失败 | 停止后续 stage；不卸载已完成 additive install |
| custom `.nrmrc` taobao | `nrm del taobao`，绝不 add taobao |
| bulk global 非零 | 仍 list；按 exact readback 判定 |
| unknown provider / unsafe target | report-only，final partial exit 1 |
| PNPM_HOME 仅余 store/cache | 明确保留，cleanup 可成功 |
| PNPM_HOME 含其他未知内容 | 仅删 verified globals/launcher，保留未知，partial |
| `ZDOTDIR` 为相对路径或 HOME 外路径 | configure 失败，不写 shell 文件；保留已完成 additive install |
| 单项 cleanup 失败 | 继续其余已授权 item，final exit 1 |

## 5. Good / Base / Bad Cases

- Good：fake runner 断言 fnm 使用 `fnm exec --using <version> -- ...`；nvm 使用固定 bash script 与 env，不调用 ambient pnpm。
- Good：bulk `vp install -g` 失败后依然读一次 JSON，实际匹配项标记 installed。
- Good：纯 nvm/fnm 环境中，`zz` 先在 TempDir 读回 exact Node/pnpm，再于项目 cwd 直调所选 manager 的 pnpm；preview 展示执行器、三个固定声明与 approval/frozen 步骤。pnpm 10.1+ fake runner 断言交互 approval 无 `--all`，pnpm 7/9 不发 approval 命令，pnpm 10 `<10.1.0` 零 mutation 拒绝。
- Good：保守 fnm 写 `--use-on-cd`；保守 nvm 写 `.nvmrc` hook；重跑内容不变，切换 manager 只保留一个 managed block，终报仅为真正改变的文件列 `source <file>`。
- Good：从 Fish 启动且 zsh 可用时，`.zshenv` 与 Fish `conf.d` 各一 managed block；`.zshrc/.zprofile/config.fish` 无重复 loader。
- Base：用户拒绝第二次确认，已装 Vite+/nrm/shell block 保留，任何旧 provider 不删。
- Bad：让 `zz` 先要求 Vite+；用 ambient `pnpm` 执行 nvm/fnm 项目；仅修改当前 Fish 配置而遗漏 zsh；在 `.zshenv/.zshrc/.zprofile` 全部追加同一 loader；通过 `command -v pnpm` 作为全部 inventory；拼接 shell command；删除整 HOME、Cellar、共享 `.local/bin` 或 pnpm store。

## 6. Tests Required

- CLI：root/zz/help/version；`zz extra`、unknown positionals/business flags exit 2；root 与 `zz` 无 TTY exit 1。
- Runner：full argv/env/order；proxy allowlist/redaction；无宿主 brew/nvm/fnm 依赖。
- FS：TempDir HOME、concurrent content、mode、symlink chain、outside HOME、shared parent。
- Project migration：四预置与 custom exact semver、JSON field preservation、`.nvmrc` create/update、`.node-version` correct/wrong/broken/regular/directory、preview cancel zero mutation、project-root concurrent guard；Vite+/nvm/fnm 单候选、多个候选与零候选；pnpm 7/9 与 10+ 的 provider-specific argv/cwd/env/order/failure stop。
- Conservative：matrix、nvm/fnm exact command、Corepack realpath ownership、pair failure stops cleanup、fresh provider residual。
- Aggressive：installer env、independent Node/pnpm fixture、nrm sequence、one bulk command + one list, JSON extra field、partial readback。
- Cleanup：formula dependency display/refusal、fnm launcher/data/multishell target、PNPM_HOME unknown preservation、all Bun globals、references report-only。
- Shell：Fish 启动仍创建 zsh `.zshenv`；上游/CLI loader 去重；nvm/fnm 在 zsh/Fish/bash 的 auto-switch block、幂等互换、Fish block balance、source hint only-if-changed；configure 与 cleanup target 一致；HOME 外 `ZDOTDIR` 拒绝。
- Hosted installer：`sh -n`、archive naming、SHA-256 contract；Docker/manual E2E remains user-owned.

## 7. Wrong vs Correct

Wrong:

```rust
Command::new("sh").arg(format!("nvm use {version}; npm i -g {spec}"));
```

Correct:

```rust
let mut spec = nvm_exec_spec(&nvm_root, version, "npm", &["install", "-g", package]);
spec.env.insert("NVM_NODEJS_ORG_MIRROR".into(), NODE_MIRROR.into());
runner.run(&spec)?;
```

Wrong:

```rust
let vp = snapshot.vite_plus()?;
vp_install(&vp, project_root)?;
```

Correct:

```rust
let executor = choose_executor(context, &selected_pair)?;
run_package_manager(context, project_root, &selected_pair, &executor)?;
```

Wrong:

```rust
fs::remove_dir_all(home.join(".local/bin"))?;
```

Correct:

```rust
remove_known_path(&home, &home.join(".local/bin/fnm"))?;
```

Wrong:

```rust
upsert_vite_block_last(&zshrc, ShellKind::Zsh);
upsert_vite_block_last(&zprofile, ShellKind::Zsh);
```

Correct:

```rust
for (shell, path, enabled) in shell_config_plan(home, environment) {
    reconcile_vite_loader(&content, shell, enabled);
}
```
