# 本机手工 E2E fixtures

这些脚本会操作真实 HOME。执行前须输入 `RESET`；非交互运行须显式设置 `NLAB_E2E_CONFIRM=1`。每次先保存 shell 配置、nrm、Bun global manifest 与工具清单至：

```text
~/.local/state/nlab-node-env-init-manual-e2e/snapshots/
```

## 独立场景

| 脚本 | 预置 | 独占分支 |
| --- | --- | --- |
| `reset-vite-plus.sh` | 仅清除 Vite+ 与其 shell loader | 上游 `vp implode --yes` + HOME allowlist fallback |
| `setup-fish-fnm-maximal.sh` | fnm 四个 Node、npm/Bun/PNPM_HOME globals、file global、multishell、reference | Fish shell transform |
| `setup-zsh-fnm-maximal.sh` | 与 Fish maximal 相同 | zsh shell transform |
| `setup-zsh-nvm-only.sh` | 仅 nvm；Node 14 x64 + Node 18 globals | 单 manager 自动选择、Rosetta runtime inventory |
| `setup-zsh-dual-manager.sh` | fnm + nvm；覆盖 Node 14/16/18/20/22/24 | conservative manager 二选一；aggressive 双 manager cleanup |
| `setup-zsh-no-manager.sh` | 无 Node manager | conservative 转 aggressive/取消 |
| `setup-zsh-partial-cleanup.sh` | maximal + PNPM_HOME unknown file + unknown pnpm provider | report-only、partial cleanup、exit 1 |
| `setup-zsh-nrm-custom-taobao.sh` | maximal + `.nrmrc` custom `taobao` override | 预期失败回归：暴露当前 nrm built-in/custom 冲突处理缺口 |

拆分缘由：

- fnm-only、nvm-only、双 manager、无 manager 在同一时刻互斥，不能用一套 HOME 同时验证选择分支。
- Fish 与 zsh 初始化语法、配置文件不同，不能以“同一脚本换参数”证明两条 shell transform。
- unknown provider/unknown PNPM_HOME 内容必令 cleanup partial；若混入正向 maximal，便无法验证成功收敛。
- custom `taobao` 若阶段二处理失败，会阻断 global/cleanup，故独立于正向 maximal。
- npm/Bun/PNPM_HOME globals、多 Node、多版本去重、file source、multishell、reference 可共存，故合并至 maximal。

当前 `setup-zsh-nrm-custom-taobao.sh` 是故障复现入口，不是正向通过场景：实际 nrm 不允许 `nrm del taobao` 删除 built-in 名称，而当前 Rust CLI 也尚未识别 INI 形式的 `[taobao]` override。该 case 应在阶段二稳定暴露问题；修复 CLI 后再把它改为通过门禁。

maximal 将可共存的分支置于一机：

- Node 16/20/22/24 分散 npm globals；同包多版本用于最高 exact semver 选择。
- macOS arm64 的 Node 14.21.3 官方仅有 x64 archive，故置于 nvm/dual 场景并要求 Rosetta；不令 fnm 正向场景承担架构特例。
- Bun globals；Bun runtime 应在 aggressive cleanup 后保留。
- Node 16 npm-global pnpm、Node 20 Corepack pnpm、独立 PNPM_HOME global。
- `nlab-local-only` file global；应仅报告为不可重建。
- fnm Homebrew provider、data root、multishell、shell 初始化。
- `.proto` 仅作保留标记；运行时 reference 仅报告。

## 执行

先构建临时 binary：

```bash
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./packages/cli/install.sh
```

任选一个独立 setup 脚本；其末尾会进入对应 login shell：

```bash
./packages/cli/scripts/manual-e2e/setup-fish-fnm-maximal.sh
./packages/cli/scripts/manual-e2e/setup-zsh-fnm-maximal.sh
```

进入新 shell 后运行：

```bash
/tmp/nlab-node-env-init-bin/nlab-node-env-init
```

代理环境：

```bash
NLAB_E2E_PROXY=http://127.0.0.1:7890 \
  ./packages/cli/scripts/manual-e2e/setup-zsh-fnm-maximal.sh
```

脚本不由 case 参数分发；每个入口固定一种前置状态。切换场景会再次快照并重建 fixture。

## 回传测试记录

打开本地测试台：

```bash
open packages/cli/scripts/manual-e2e/test-report.html
```

页面列出各脚本的固定选择、expected exit、关键应见/禁止结果，并为 setup、CLI、post-check 分置粘贴区。内容只存浏览器 localStorage；“复制 Markdown 汇总”可直接生成回传文本。

每个 setup 进入对应 login shell 后，使用此 wrapper 运行 CLI，并自动接续只读状态采集：

```bash
sh -c '/tmp/nlab-node-env-init-bin/nlab-node-env-init; code=$?; printf "\nCLI_EXIT=%s\n" "$code"; ./packages/cli/scripts/manual-e2e/collect-state.sh; exit "$code"'
```

`collect-state.sh` 仅读取 Vite+、manager roots、Bun globals、PNPM_HOME、shell syntax/loader 与 report-only reference；不执行安装、卸载、删除或 shell 改写。

## Expected matrix

| Case | 固定选择 | Expected exit | 核心 oracle |
| --- | --- | ---: | --- |
| Fish fnm maximal | aggressive / Yes / Yes | 0 | 6 个 registry globals 迁移；local file 仅报告；Bun globals、fnm、verified PNPM_HOME 清理；Fish syntax 通过 |
| zsh fnm maximal | aggressive / Yes / Yes | 0 | 与 Fish maximal 同迁移集合；zsh fixture 清理且 loader 唯一 |
| nvm only | conservative / nvm / Yes / Yes | 0 | 五组 pair 由 nvm 精确执行；nvm 保留；无 Vite+ |
| dual manager aggressive | aggressive / Yes / Yes | 0 | 合并四 provider globals；nvm 与 fnm 均清理 |
| dual manager conservative | conservative / fnm / Yes / Yes | 0 | 出现 manager 二选一；仅 pnpm provider 收敛；两 manager 均保留 |
| no manager switch | conservative / switch Yes / Yes / Yes | 0 | 明示无 manager 后经确认改投 Vite+ |
| no manager cancel | conservative / switch No | 0 | 首次 mutation 前取消；Vite+ absent |
| partial cleanup | aggressive / Yes / Yes | 1 | unknown PNPM_HOME/provider 保留；其余 cleanup 继续；final partial |
| custom taobao | aggressive / Yes | 1 | 当前预期阶段二失败，后续 stage skipped，无 destructive cleanup |
| reset Vite+ | RESET；不运行 CLI | 0 | 仅 Vite+ 与 loader 移除；其他 provider/runtime 不动 |

maximal 正确 registry migration 集合固定为：

```text
cowsay@1.6.0
eslint@9.10.0
is-docker@3.0.0
prettier@3.4.2
typescript@5.9.3
zx@8.3.0
```

另须出现 `nlab-local-only@1.0.0` 的“仅报告，无法可靠重建（本地 file）”。Bun 的 `cowsay/eslint/is-docker/nrm/typescript` 均须在 cleanup 后自 Bun global manifest 消失；Bun runtime 保留。
