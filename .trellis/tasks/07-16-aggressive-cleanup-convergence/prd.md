# 激进清理收敛与引用分类修复

## Goal

修复实机激进模式末段的错误 partial、PNPM_HOME 旧 launcher 残留与旧 runtime 引用噪声；所有预期阶段错误均进入完整终报，仅对可逆配置作条件回滚。

## Background

- 实机流程完成 Vite+、Node/pnpm、global 迁移与主要旧环境清理后，以 `exit 1` 结束。
- `FNM_MULTISHELL_PATH` 指向 session 子目录，却被当作 `fnm_multishells` 根；父根已删除后，子目录验证失败产生误报。
- PNPM_HOME 清理仅处理根下 `global/pnpm/pnpx`，遗漏 `bin/pnpm`、`bin/pnpx`、`bin/pn`、`bin/pnx`；通用 `store` 虽按需求保留，却被当成 unknown 令结果 partial。
- reference scanner 对 `.config` 内文件作宽泛 `/node`、`/npm` 等 substring 匹配，误报 URL、lockfile、package name、注释与扫描进程自身。
- install/configure/global 阶段以 `?` 直接返回顶层错误，不能生成分阶段“已完成/未完成/保留/回滚”终报。
- 实机 Fish 配置中的 PNPM_HOME 由多行 `if ... end` 管理；旧清理逐行删除命中项后遗留孤立 `end`，导致下一次 Fish 启动语法失败。
- Fish fnm maximal 复测虽 exit 0，实际仅迁移 3/6 registry candidates；Bun 五 globals 与 PNPM_HOME verified global/launchers 仍存，另有 loader 重复与 stale-PATH filter 误报，属于 false success。

## Requirements

### R1. fnm multishell 幂等清理

- 将 `FNM_MULTISHELL_PATH` 归一为名为 `fnm_multishells` 的已验证祖先，不将 session 子目录加入根集合。
- 同一父子路径去重；已随父根删除的路径视为 already absent，不产生 false partial。
- 保持 HOME、symlink、marker 安全校验。

### R2. PNPM_HOME 精确收敛

- 删除已验证 global 数据与 pnpm standalone launcher，包括根布局和 `bin/pnpm|pnpx|pn|pnx`。
- `store`/cache 明确保留，不计 unknown，不令结果失败。
- 除已知 launcher、global 数据与通用 store/cache 外，任何未知内容保留并令结果 partial。
- 只操作 fresh inventory 得到的 HOME 内 PNPM_HOME，不删除共享父目录。

### R3. 旧 runtime 引用三态分类

- reference 必须关联本次 cleanup plan 的 exact path/provider，而非仅凭通用 substring。
- 分类为 `Affected`、`Uncertain`、`Unaffected`；preview 与 final 仅逐项展示前二者，`Unaffected` 只报过滤数量。
- URL、lockfile/package metadata、注释、Vite+/Bun 路径、扫描命令自身不得列为受影响。
- shell/LaunchAgent/daemon/PM2/crontab/process 中命中将删除 absolute runtime/root，或明确调用将卸载的 nvm/fnm，列为 `Affected`；动态变量无法解析者列为 `Uncertain`。
- references 始终 report-only，不改文件、不停进程。

### R4. 完整阶段终报与窄回滚

- install、configure、global、cleanup 均产出具名 stage outcome；预期 command/IO/decode/unsafe 错误不得绕过终报。
- fatal 阶段失败停止后续阶段；终报展示已完成阶段、失败阶段、未执行阶段、保留 mutation 与已执行回滚。
- configure 失败时，仅恢复内容仍等于本次写入值的 shell 文件；nrm 若可安全快照则同样条件恢复。
- global 已成功安装项、Vite+、runtime/package 安装不因后续失败卸载。
- cleanup 逐项捕获并继续；provider uninstall 与 recursive delete 不宣称可回滚。
- 不吞 panic 后继续执行；panic 不纳入业务 rollback。

### R5. Fish 配置结构安全

- 清理 Fish 中位于 block header 的 nvm/fnm/PNPM_HOME 引用时，删除对应完整、平衡的 block，不遗留 `end`。
- PNPM_HOME 的后置 shell 清理沿用同一 Fish 结构规则，不再使用无上下文的逐行过滤。
- manual E2E 重写 Fish 文件前后执行 `fish -n`；仅自动修复本版本已知的 `# pnpm / end / # pnpm end` 孤立残片，其他既有语法错误直接停止且不覆盖原文件。
- manual E2E 追加 fixture 通过临时文件校验后原子替换，校验失败保持原配置。

### R6. Vite+ 下载瞬断重试

- Vite+ installer 仍只使用系统 `curl` 与当前 session 标准 proxy 环境。
- 对 TLS reset 等 curl 原本不重试的瞬时错误启用 `--retry-all-errors`，沿用有限 `--retry 3`、timeout 与失败终报。
- 不自动猜测或启动本地代理；代理不可用时仍明确失败，不进入后续 mutation。

### R7. Manual E2E 回传台

- 逐一列出所有 `scripts/manual-e2e/*.sh` 的固定前置、应选交互、预期 exit、关键应见与禁止结果。
- 提供一条通用 CLI + post-state collector 命令；collector 仅读 HOME/provider 状态，不 mutation。
- 提供本地静态 HTML，为各 case 分置 setup、CLI、post-check 输出粘贴区；自动保存于浏览器 localStorage，并可复制 Markdown 汇总。
- 明示 case 间互斥，切换前须重跑其 setup；不得把当前已知缺陷写成预期成功。

### R8. Maximal false-success 待修

- 每个 nvm/fnm runtime 的 npm inventory 必须绑定该 runtime 的 Node/PATH；不得令 absolute npm shebang 落到 Vite+ ambient Node。
- `BUN_INSTALL=$HOME/.bun` 时 global root 应为 `$BUN_INSTALL/install/global/node_modules`；五个 detected Bun globals 皆参与候选与 cleanup。
- PNPM_HOME launcher 即使 realpath 与某 Corepack shim 相同，仍保留其独立 provider/path identity；verified global/launcher 必须进入 cleanup target。
- 仅过滤 `fnm_multishells` stale PATH 的 shell 逻辑为 unaffected，不列风险；preview 后被 shell cleanup 解决的引用不得在 final 假称仍为 report-only 风险。
- 上游 Vite+ loader 与 CLI managed block 收敛为唯一有效 loader；zsh/bash 的 PNPM shell block 不遗留空 `case/esac`。
- 无论 CLI 从 Fish 或其他 shell 启动，只要 zsh 可用，均须保证 `$ZDOTDIR/.zshenv`（未设置时为 `~/.zshenv`）能加载 Vite+，供 AI/非交互 zsh 使用；不得仅依赖当前 shell 的配置文件。
- 任何 required inventory diagnostic、预期 fixture package 缺失或 residual verified provider 都不得 exit 0。

### R9. FE dist 与根 release 分层

- VitePress 固定以 `/node_cli_initializer/` 为部署 base；`index.html`、404、`guide/`、`maintainer/`、`hashmap.json` 与 `img/terminal.svg` 置于 `dist/webserver`；route HTML 须保留以支持直访、刷新与预渲染首屏。
- build 生成的 JS/CSS/font/image/media 只置于 `dist/static`，生成 HTML 的 asset URL 统一索引至 `https://s1.zhuanstatic.com/u/node_cli_initializer/static/**`；`terminal.svg` 以 `/node_cli_initializer/img/terminal.svg` 引用。
- CLI archive/checksum 由 pre-commit 写入并提交到根 `release/<version>`；FE build 仅读取校验，不复制进 `dist`。
- hosted installer 同字节置于 `dist/webserver/install.sh` 与 `dist/static/install.sh`；其默认 release base 指向 GitLab `master/release`，运行时仍可覆盖。
- 本地 HTTPS server 以 `dist/webserver` 为根，并映射 `/node_cli_initializer`、`/static` 与 `/release`；assembler、verification 与 Node integration test 同步新布局。

## Acceptance Criteria

- [x] `FNM_MULTISHELL_PATH=<root>/<session>` 只计划/删除 `<root>`，无 `not a verified fnm multishell root`。
- [x] 已删除 multishell target 再执行为幂等成功。
- [x] PNPM_HOME 中 `global` 与四个已验证 launcher 被清；`store` 保留且单独存在时 exit 0。
- [x] PNPM_HOME 含 `keep-me.txt` 时保留该文件并 exit 1。
- [x] `/node_ai_transpond`、`node_modules`、lockfile package name、注释皆不逐项展示。
- [x] 指向 fresh cleanup target 的 absolute runtime path 列为 `Affected`；动态 nvm/fnm 引用列为 `Uncertain`。
- [x] install/configure/global 任一预期失败均输出一次完整终报与 exit 1；后续 destructive stage 不执行。
- [x] cleanup 单项失败不阻断其他授权项，终报列出 partial。
- [x] 多行 Fish PNPM_HOME/fnm block 清理后 block 平衡，无孤立 `end`。
- [x] manual E2E 能窄修复已知孤立 pnpm 残片；对其他非法 Fish 输入拒绝覆盖。
- [x] Vite+ installer curl 含有限 `--retry 3 --retry-all-errors`；TLS 瞬断可重试。
- [x] README 与 HTML 覆盖 7 个 setup、reset 及 dual/no-manager 分支的预期。
- [x] collector 仅读取状态，shell syntax 通过；HTML 可解析、字段可本地保存并导出。
- [ ] maximal 迁移固定 6 个 registry candidates，另列 local file report-only；Bun/PNPM_HOME 均收敛且无重复 loader/误报，方可 exit 0。
- [ ] Fish 启动激进模式后，干净 zsh login/non-interactive shell 可解析 `vp`；重复上游/CLI loader 被收敛。
- [x] FE build 生成 `dist/webserver/{index.html,404.html,guide,maintainer,hashmap.json,img/terminal.svg,install.sh}` 与 `dist/static/{js,css,font,img,media,install.sh}`；页面以 `/node_cli_initializer/` 为 base，build asset URL 使用固定 zhuanstatic CDN，两 installer 相同，dist 根无 index/release archive。
- [x] fake Runner 与 TempDir HOME 覆盖上述行为；不运行真实 provider/manual E2E。
- [x] `cargo fmt --check`、`cargo clippy --all-targets --all-features -- -D warnings`、`cargo test --all-targets --all-features`、`cargo build --release`、`git diff --check` 通过。

## Out of Scope

- destructive cleanup 的全局 transaction/journal replay。
- panic 后继续 mutation。
- 自动改写 LaunchAgent、crontab、PM2 或停止进程。
- 运行用户负责的真实 HOME/manual E2E。
