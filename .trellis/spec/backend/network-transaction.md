# Scenario: Interactive Rust Toolchain Convergence

## 1. Scope / Trigger

适用于 root CLI、Vite+ bootstrap、nvm/fnm 精确执行、nrm、global migration、shell mutation、provider cleanup 或 hosted installer 的变更。它们跨越命令、环境、文件与破坏性操作，必须遵循本契约。

## 2. Signatures

```text
nlab-node-env-init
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

- 仅交互运行；mode/manager 不能由 flags 推断。
- 首次确认前零 mutation。第二次确认基于 fresh cleanup facts；拒绝时保留新环境与旧环境，exit `1`。
- 标准 proxy 键仅能以 subprocess env overlay 继承：`HTTP(S)_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写形式。
- 固定 Node mirror：`https://npmmirror.com/mirrors/node/`；npm registry：`https://registry.npmmirror.com/`。
- Vite+ installer、shim、global install、pnpm fixture 均显式传 `VP_NODE_DIST_MIRROR`、`NPM_CONFIG_REGISTRY`、`npm_config_registry`，不能等待后续 nrm 配置。
- Vite+ installer 的系统 `curl` 使用有限 `--retry 3 --retry-all-errors`，覆盖 TLS/connect 瞬断；不得禁用 TLS 校验、无限重试或猜测本地代理。
- nrm 配置只修复/新增 `zz=https://rcnpm.zhuanspirit.com/`，移除 custom taobao 覆盖并 `nrm use taobao`；禁止 `nrm add taobao`。
- 保守：两阶段（pairs -> provider cleanup）；任一 pair 失败停止 cleanup。Node 14/16 npm-global；20+ 需 `pnpm` 与 `pnpx` 同属目标 Corepack 才使用 Corepack。
- 激进：install -> configure -> Vite+ globals -> cleanup。globals 至多一条 `vp install -g <all specs>`，无论 bulk status 都恰好一次 `vp list -g --json`；missing/mismatch/unscheduled 均 failed，不能 retry。
- cleanup target 必须来自当前 fresh fact，且通过 HOME/no-symlink/canonical/kind-marker 校验。HOME 外公式只 `brew uninstall`，Cargo fnm 只 `cargo uninstall fnm`。
- `FNM_MULTISHELL_PATH` 先归一至 basename 为 `fnm_multishells` 的祖先根；session 子目录不得独立成为 recursive-delete target。
- PNPM_HOME 只删除 verified global 数据及 `pnpm/pnpx/pn/pnx` launcher；`store`/cache 明确保留且不算 partial，其他未知内容保留并算 partial。
- Fish shell cleanup 不得逐行删除 block header 后遗留 `end`；header 命中 nvm/fnm/PNPM_HOME 时按嵌套深度删除完整 block，manual fixture 重写须经 `fish -n` staged validation 后才替换原文件。
- shell 配置不以当前 `$SHELL` 为唯一目标：zsh 可用时，Fish 启动的激进流程亦须配置 `${ZDOTDIR:-$HOME}/.zshenv`，供 AI/非交互 zsh 载入 Vite+；Fish 以 `conf.d/vite-plus.fish` 为 canonical target。
- configure 与 cleanup 共用同一 shell target plan。zsh/Fish 启动链仅保留 canonical CLI managed block；上游 `# Vite+ bin (https://viteplus.dev)` snippet 与非 canonical 旧 block 必须移除。`ZDOTDIR` 仅接受 HOME 内绝对路径，否则在 shell mutation 前失败。
- reference 候选必须关联 fresh cleanup exact path/provider；逐项仅展示 `Affected`/`Uncertain`，URL、lockfile、dependency metadata、注释与扫描进程自身过滤。

## 4. Validation & Error Matrix

| 条件 | 结果 |
| --- | --- |
| unsupported OS/arch | mutation 前失败 |
| business flag/positionals | usage 2 |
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
- Good：从 Fish 启动且 zsh 可用时，`.zshenv` 与 Fish `conf.d` 各一 managed block；`.zshrc/.zprofile/config.fish` 无重复 loader。
- Base：用户拒绝第二次确认，已装 Vite+/nrm/shell block 保留，任何旧 provider 不删。
- Bad：仅修改当前 Fish 配置而遗漏 zsh；在 `.zshenv/.zshrc/.zprofile` 全部追加同一 loader；通过 `command -v pnpm` 作为全部 inventory；拼接 shell command；删除整 HOME、Cellar、共享 `.local/bin` 或 pnpm store。

## 6. Tests Required

- CLI：help/version；unknown/positionals/business flags exit 2；无 TTY exit 1。
- Runner：full argv/env/order；proxy allowlist/redaction；无宿主 brew/nvm/fnm 依赖。
- FS：TempDir HOME、concurrent content、mode、symlink chain、outside HOME、shared parent。
- Conservative：matrix、nvm/fnm exact command、Corepack realpath ownership、pair failure stops cleanup、fresh provider residual。
- Aggressive：installer env、independent Node/pnpm fixture、nrm sequence、one bulk command + one list, JSON extra field、partial readback。
- Cleanup：formula dependency display/refusal、fnm launcher/data/multishell target、PNPM_HOME unknown preservation、all Bun globals、references report-only。
- Shell：Fish 启动仍创建 zsh `.zshenv`；上游/CLI loader 去重；configure 与 cleanup target 一致；HOME 外 `ZDOTDIR` 拒绝。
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
