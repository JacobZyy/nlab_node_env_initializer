# 以 Rust 重构双模式 CLI

## Goal

以 Rust 重写 `nlab-node-env-init` 唯一根命令，按 `docs/激进模式流程重构梳理.md` 与 `docs/保守重构方案.md` 重建清晰分层、低耦合、可单元测试的 macOS/Linux Node/pnpm 工具链初始化器；完成后 Rust 为唯一业务实现，并由独立 `install.sh` 安装原生 binary。

## Background

- 当前交付物是 Node 22+ ESM 单 bundle，npm bin 指向 `dist/index.mjs`（`package.json:2-15`），入口与流程、探测、计划、执行、迁移、清理散布于 `src/index.ts`、`src/app.ts` 与 `src/lib/**`。
- 当前公共命令只有 `nlab-node-env-init`，位置参数与旧 subcommand 均应拒绝（`src/index.ts:11-39`）。
- 两份用户指定文档均标为“讨论稿”，但本任务将其视为目标行为真源；与旧 `README.md`、`AGENTS.md`、TypeScript 测试冲突处，以两份文档及本 PRD 为准。
- Rust 工具链已存在：`rustc 1.97.0`、`cargo 1.97.0`，当前分支为 `refactor/refactor-by-rust`。
- 既有 `07-14-curl-bootstrap-standalone-entry` 规划解决无 Node 冷启动；本 Rust 原生二进制天然消除运行时 Node 依赖，故新任务应取代其业务实现方案，勿并存两套业务入口。

## Requirements

### R1. Rust 单一实现与 CLI 契约

- Rust binary 名固定为 `nlab-node-env-init`；只提供根命令，不新增 subcommand、alias 或旧入口兼容分支。
- 仅交付原生 binary 与安装它的 shell script；不保留 npm package、`npx @zz-yp/nlab_node_env_initializer`、JavaScript launcher 或 platform npm package。
- 第一版不提供业务参数：删除旧 `--mode`、`--manager`、`--cleanup-old-env`、`--proxy`、`--non-interactive`、`--yes`、`--verbose`、`--nrm-provider`；仅保留 `--help/-h` 与 `--version/-V`。
- 直接运行命令后，以交互提示选择 conservative/aggressive；必要时再选择 nvm/fnm。拒绝位置参数与未知参数，usage error 返回 `2`，业务失败返回 `1`。
- 第一次确认发生在任何安装或文件修改之前；此时取消，机器保持原样。
- 完成安装/配置后，CLI 重新扫描准确的旧环境，再第二次询问是否清理。若拒绝，不删除旧环境，也不撤销已完成的新安装/配置；最终明确报告“清理未完成”并返回 `1`。
- TypeScript 业务源码、Vitest/tsdown 构建链及旧 Node bundle 在 Rust 达成单测与构建门禁后删除；不得长期维护双实现。

### R2. 分层与可测试边界

- composition root 只编排 `detect -> choose -> plan -> execute -> report`，不得混入 provider 解析、shell 文本变换或删除安全判断。
- 领域层只含不可变 snapshot、plan、inventory、cleanup target、outcome 等数据与纯规则。
- 外部命令统一经可替换的 command runner；HOME、environment、terminal/prompt 与输出均显式注入，文件函数只接受注入根路径。单测使用临时 HOME 和 fake command runner，禁止访问真实 HOME、网络、Homebrew 或系统 package manager。
- conservative 与 aggressive 共享 command、shell、provider inventory、semver、报告、安全删除等基础模块；模式特有规则各自隔离。
- 不为单一实现增加 factory、插件系统或预留抽象；只建立单测替身所需 trait。

### R3. 保守模式

- 业务流程仅含两阶段：安装五组 Node/pnpm pair；清理非 Corepack、非 npm-global pnpm provider（`docs/保守重构方案.md:5-20`）。
- 只复用已有 nvm/fnm；二者并存时交互选择；无 manager 时明确转入 aggressive；Proto 完全不参与（同文档 `:23-30`）。第一版无非交互入口。
- 固定矩阵与 provider 规则严格遵循同文档 `:32-61`：Node 14/16 用 npm-global；Node 20/22/24 优先有效 Corepack，否则 npm-global；精确经选定 manager 操作目标 Node。
- 任一 pair 安装失败即停止，不进入 cleanup。
- 安装完成后检测 PATH、全部 nvm/fnm Node、PNPM_HOME、Homebrew 与 `@pnpm/exe` provider；计划展示准确 path/realpath/version/ownership/global impact（同文档 `:63-96`）。
- 只清理非保留 provider；清理前确认；危险或归属不明路径只报告；清理后 fresh detection，有残留或未知 provider 则整体失败（同文档 `:98-144`）。
- 不安装 fnm、不配置 default Node/nrm/manager hook、不迁移 globals、不清理 Node manager（同文档 `:146-155`）。

### R4. 激进模式四阶段

- 用户可见业务阶段仅为安装、配置、配置 Vite+ global 环境、清理；backup/journal 仅可作为内部控制，不另立用户阶段（`docs/激进模式流程重构梳理.md:5-29`）。
- 安装：复用有效 canonical Vite+，否则运行无版本 pin 的上游 installer；安装上游 default Node/pnpm；独立预装五个 Node 版本与三个 pnpm 版本，不持久绑定 pair；安装 nrm（同文档 `:59-126`）。Vite+ installer、shim、global install 与 package-manager 下载均显式使用 `https://registry.npmmirror.com/`，不依赖用户当前 npm source。
- 配置：新增或修复 `zz=https://rcnpm.zhuanspirit.com/`，移除覆盖内置 `taobao` 的冲突项，执行 `nrm use taobao` 并验证当前 registry 为 `https://registry.npmmirror.com/`；`zz` 只保留为可选 source。把 Vite+ block 置于 shell 配置末尾，但此时不删旧 manager/PNPM_HOME/PATH（同文档 `:128-148`）。
- Vite+ globals：阶段开始时 fresh detect 全部 nvm/fnm/Homebrew Node/PNPM_HOME/Bun globals；按 package 名选择本机最高精确 semver，排除 `npm/corepack/pnpm/nrm`，不可重建来源只报告；在无项目版本声明的临时目录仅执行一条批量 `vp install -g`，随后 `vp list -g --json` 回读结果（同文档 `:150-230`）。
- global 批量安装失败不重试、不阻断 cleanup；失败、版本不符、未调度项均列为失败；最终 cleanup 确认逐项展示将永久丢失的旧副本（同文档 `:221-232`）。
- cleanup 开始时重新检测旧 shell/provider/globals/references 与迁移失败项，再展示准确范围并取授权；不得复用入口 snapshot 猜删除对象（同文档 `:234-251`）。
- cleanup 按同文档 `:253-400` 执行：精准清理 shell、nvm、fnm launcher/data/multishell/provider、相关 Homebrew formula、PNPM_HOME global/launcher、全部已检测 Bun globals；Homebrew/Cargo 使用正式 uninstall 命令；逐项失败继续并最终报 partial failure。
- 旧 runtime reference 仅扫描文档列明入口并报告，不自动改写任务、不停止进程（同文档 `:352-375`）。
- Proto 完全忽略；Bun runtime、通用 pnpm store/cache、无关 Homebrew formula 与 HOME 外未知路径保留（同文档 `:387-393`）。
- 不建立独立最终全量验证门禁；只检查本次命令直接结果及 global 回读（同文档 `:402-413`）。

### R5. 网络、代理与安全修改

- 第一版无 `--proxy` 参数；子进程只继承当前 shell 已有的 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写同名变量，不写入任何持久配置，日志不输出其值。
- 保守模式先检查 manager 命令、Node mirror manifest 与 npm registry 是否可达；实际 Node/pnpm 下载、完整性校验与安装仍由选定的 nvm/fnm/npm/Corepack 完成。CLI 不再额外下载一份 manager 不会使用的 archive。
- 激进模式由 Vite+ installer/shim 下载；调用继承当前 shell proxy，并显式使用 Node mirror 与 taobao package registry。
- 所有 recursive delete 必须通过 HOME/provider allowlist、symlink/realpath 与目标结构验证；不删除共享目录或通用 cache。
- shell 文件修改采用读后校验与原子替换；若保留 backup/journal，只覆盖本次实际修改文件，不宣称可回滚已执行的 provider uninstall 或 recursive delete。
- destructive cleanup 仅在精确范围展示并由用户第二次交互确认后执行。

### R6. 单元测试与开发门禁

- 为非平凡规则保留最小聚焦单测；覆盖两文档 `开发阶段负责` 所列除 Docker E2E 外全部可隔离行为。
- 至少覆盖：CLI help/version/未知参数/退出码、交互 mode/manager 选择、五组矩阵、Corepack ownership、provider inventory/cleanup plan、proxy 环境继承与日志脱敏、command error、shell 幂等变换、semver 去重、单次批量 Vite+ globals、结果回读、fnm 多路径安全删除、Homebrew/Cargo uninstall、PNPM_HOME/Bun cleanup、runtime reference scan、partial cleanup report。
- 单测不得访问真实网络或 HOME；使用 `tempfile` 与 fake runner/filesystem fixture。
- 质量门禁：`cargo fmt --check`、`cargo clippy --all-targets --all-features -- -D warnings`、`cargo test --all-targets --all-features`、`cargo build --release`、release binary `--help/--version`、`git diff --check`。
- E2E、真实 HOME mutation、真实 Vite+/Homebrew/Cargo/provider 执行由用户完成；本任务不运行。

### R7. 文档与仓库收敛

- 更新 `README.md`、`AGENTS.md`、Trellis backend spec 与开发命令，使其只描述 Rust 实现和两份新流程。
- 保留两份源需求文档；若实现发现歧义，先回写本 task 决策，不暗改业务语义。
- 删除 npm package、Node/TypeScript 构建、测试与依赖文件；保留用户手工 E2E 资产时，改为调用 Rust binary，不在本任务运行。
- 提供仓库根 `install.sh`。在源码仓库直接执行时，脚本检测相邻 `Cargo.toml`，运行 `cargo build --release` 并安装本机 binary；故本地基础测试只需 `NLAB_INSTALL_DIR=/tmp/nlab-bin sh ./install.sh`。
- 线上入口形态为 `https://<host>/nlab-node-env-init/install.sh`。脚本检测 macOS/Linux 与 x86_64/arm64，从静态 artifact base 下载对应压缩包及 SHA-256，校验后安装到 `~/.local/bin/nlab-node-env-init`，不自动运行交互 CLI。
- 正式静态站须同时提供 `install.sh`、platform archives 与 `.sha256`；若 archive 位于 GitLab/S3 等其他 host，则只需在脚本的一处 base URL 指向该 host。不得把四个平台 binary 内嵌为一个巨型 shell 文件。
- 另提供本地 release-site 与 HTTPS helper，用于可选地复验线上下载路径；基础本地测试不依赖 HTTPS server。正式域名、上传与托管后续处理。
- 既有 `07-14-curl-bootstrap-standalone-entry` 与 `07-15-aggressive-migration-output-cleanup` 的旧 TypeScript 方案不继续扩展；Rust task 完成时在 task/handoff 中说明取代关系。

## Acceptance Criteria

- [x] AC-01（R1/R7）：仓库仅有一套 Rust 业务实现；`cargo build --release` 产出 `nlab-node-env-init`，无 TypeScript CLI/bundle 业务入口残留。
- [x] AC-02（R1）：第一版无业务参数；直接运行进入交互，help/version、位置参数拒绝、未知参数与退出码均有单测。
- [x] AC-03（R2）：模式编排不直接依赖真实 process/filesystem；单测可用 fake runner 与临时 HOME 完整驱动计划及失败分支。
- [x] AC-04（R3）：保守模式严格实现 manager 选择、五组 pair、provider ownership、cleanup plan/确认/执行/fresh detection；无越界功能。
- [x] AC-05（R4）：激进模式严格按安装、配置、Vite+ globals、cleanup 四阶段执行；每个需要 fresh detection 的阶段确实重新检测。
- [x] AC-06（R4）：global 去重选本机最高精确 semver，仅发一条批量 `vp install -g`；非零后仍回读并报告失败，cleanup 不被普通 global 失败阻断。
- [x] AC-07（R4/R5）：nvm/fnm/Homebrew/PNPM_HOME/Bun cleanup 与 runtime reference report 均满足精确范围、授权、partial failure、no-touch 保留边界。
- [x] AC-08（R5）：仅继承标准 proxy 环境且日志不泄密；shell 与 recursive delete 安全测试覆盖 symlink、HOME 越界、共享目录及并发修改。
- [x] AC-09（R6）：全部 Rust 质量门禁通过；用户要求的 E2E 未运行并在交付说明中列明。
- [x] AC-10（R7）：README、AGENTS、Trellis spec 与用户 E2E handoff 同 Rust 实现一致；旧冲突叙述已删除。
- [x] AC-11（R7）：用户可直接运行仓库根 `install.sh` 构建并安装到可覆盖的本地目录；hosted installer 的 archive/SHA-256/localhost HTTPS 契约已静态校验，实际下载 E2E 由用户执行。

## Out of Scope

- Windows、winget、Scoop、Chocolatey。
- 自动改写或停止 LaunchAgent/daemon/systemd/cron/PM2/运行进程。
- 删除 Proto、Bun runtime、通用 pnpm store/cache、无关 Homebrew formula。
- 运行 Docker E2E、真实 HOME mutation 或真实 provider uninstall。
- 第一版业务 CLI 参数与非交互运行。
- 真实制品上传、正式域名/发布服务器配置、跨平台交叉编译、macOS signing/notarization 与 platform npm packages。

## Decisions

- 2026-07-15：仅保留原生 Rust binary；不保留 npm/npx 入口。
- 2026-07-15：第一版仅做交互核心流程，不移植旧业务参数。
- 2026-07-15：交付入口为站点路径 `nlab-node-env-init/install.sh`；同一脚本支持源码仓库直接构建安装。线上 archive 必须另有静态地址，正式域名后定。
