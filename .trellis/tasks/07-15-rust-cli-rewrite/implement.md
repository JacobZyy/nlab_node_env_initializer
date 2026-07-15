# Implementation Plan：Rust 双模式原生 CLI

> 当前状态：实现完成，正在执行最终质量门禁。Docker/manual E2E 与真实环境 mutation 由用户执行，本 task 不运行。

## Phase 0 — 启动门禁与基线

- [x] 用户审阅 PRD/设计后启动 `07-15-rust-cli-rewrite` Trellis task，并绑定 `refactor/refactor-by-rust`。
- [x] 已加载 `trellis-before-dev`，对照两份流程文档、旧 TypeScript 实现和相关规范记录冲突：只保留原生 Rust、第一版无业务 flags、两次交互授权。
- [x] 已记录旧 ESM/npm 基线、Rust 工具链和旧手工 E2E；旧 E2E 不迁移为假阳性的 Rust 验证。

## Phase 1 — Cargo 与 CLI 骨架（AC-01/02）

- [x] 新建 `Cargo.toml`、`Cargo.lock`、`src/main.rs`、`src/lib.rs`；package/bin 固定为 `nlab-node-env-init` 2.0.2。
- [x] 仅接受空 argv、`--help/-h`、`--version/-V`；位置参数和已移除业务 flags 返回 usage `2`。
- [x] 实现编号式 mode/manager 选择、首次计划确认与 fresh cleanup 确认；无 TTY 根命令返回 `1`。
- [x] 增加 binary CLI 集成测试与 prompt 纯函数测试；首次取消经真实 `app::run` fake-runner 回归证明零外部命令。

## Phase 2 — 最小系统原语（AC-03/08）

- [x] 实现 `CommandSpec`、capture/inherit、`Runner`、`SystemRunner` 与记录完整 argv/env/order 的 fake runner。
- [x] 实现显式 `AppContext`、`HomePaths`、environment snapshot 与 prompt adapter；测试均使用 `TempDir` HOME。
- [x] 仅透传标准 `HTTP(S)_PROXY`、`ALL_PROXY`、`NO_PROXY` 及小写变量；错误 URL 脱敏且不持久写 proxy。
- [x] 实现 HOME 范围的原子文件替换、权限保留、并发 guard、symlink parent/leaf guard 与安全文件/目录删除。
- [x] 覆盖 proxy、并发内容、权限、HOME escape、symlink、共享目录和 leaf-symlink unlink 边界。

## Phase 3 — 事实模型与 fresh inventory（AC-03/04/07）

- [x] 在 `model.rs` 集中定义 matrix、registry/mirror、manager/runtime/provider/global/formula/reference/cleanup/outcome facts。
- [x] 实现 macOS/Linux platform gate、PATH 全候选、nvm/fnm runtime、Homebrew prefix/file/uses、PNPM_HOME、Corepack/npm-global/@pnpm/exe 与 pnpm/pnpx provider inventory。
- [x] 实现 npm/pnpm/Bun/Vite+ JSON decoder、exact semver 去重、Homebrew relevant binary 判定及 bounded reference scan；不访问 Proto。
- [x] 以 TempDir/fake runner 覆盖 semver、Corepack ownership、PATH 多候选与 unknown provider 分支。

## Phase 4 — 保守模式（AC-04）

- [x] 实现仅复用 nvm/fnm 的选择规则；无 manager 时明确转激进或取消。
- [x] 实现 nvm/fnm exact adapter、Node mirror/taobao preflight、五组 Node/pnpm pair、Corepack ownership 与 npm-global fallback。
- [x] 实现 pair failure stop-before-cleanup、fresh provider plan、保留集、report-only unknown 与 partial cleanup/residual 结果。
- [x] 输出 provider path、realpath、version、Node ownership、pnpx 与 global impact；Homebrew/PNPM_HOME 删除在二次确认后执行。
- [x] 覆盖 manager argv/env、Corepack 双 shim、pair failure、provider evidence 与 PNPM_HOME store 保留。

## Phase 5 — 激进安装与配置（AC-05/08）

- [x] 实现 canonical Vite+ reuse 或 curl-to-temp + bash installer（不 pipe、不 pin），并清除上游版本覆盖环境。
- [x] installer/shim/global/pnpm fixture 均显式传 `VP_NODE_DIST_MIRROR`、`NPM_CONFIG_REGISTRY`、`npm_config_registry` 和当前 session proxy。
- [x] 实现 default Node/pnpm、五个 Node 独立预装、三个 pnpm 临时 fixture 预热、nrm 安装，以及 darwin/arm64 Node 14 Rosetta/x64 特例。
- [x] 实现 zz 修复、custom taobao 删除、`nrm use taobao` readback；禁止 `nrm add taobao`。
- [x] Vite+ block 以原子写置于 shell 文件末尾；配置失败仅恢复仍匹配本次 expected-written-content 的 shell 内容，不覆写用户并发改动，也不回滚 nrm 外部状态。

## Phase 6 — Vite+ global migration（AC-05/06）

- [x] stage 入口 fresh 盘点全部 legacy globals；合法 registry/exact-semver 包同名选最高版本，保留 origins，不可重建只报告。
- [x] 在 neutral temp cwd 至多发一条 `vp install -g <all specs>`；空候选不发 install，任何 bulk status 后都恰好一次 `vp list -g --json`。
- [x] exact readback 决定 installed/failed；missing、mismatch、partial scheduling 和 invalid payload 不重试且不阻断 cleanup。
- [x] 单测覆盖 bulk failure 仍 list、JSON extra field、最高 semver 与 Vite+ registry/mirror/proxy environment。

## Phase 7 — 激进 cleanup（AC-05/07/08）

- [x] cleanup 入口 fresh detect shell、nvm/fnm/Homebrew/PNPM_HOME/Bun/references，并关联 global failure。
- [x] preview 展示 formula/version/dependent、provider realpath/version/ownership/globals 和 reference location/excerpt；仅第二次确认后执行。
- [x] 精准清理 legacy shell、verified nvm/fnm data、fnm launcher/multishell、Homebrew/Cargo provider、PNPM_HOME known globals/launcher 与所有已检测 Bun globals。
- [x] shared parent、store/cache、Bun runtime、generic Homebrew PATH、Proto 与 references 均保留；item failure 继续并汇总 partial exit `1`。

## Phase 8 — 仓库 cutover、文档与发布入口（AC-01/10/11）

- [x] 删除旧 TypeScript CLI、Vitest/tsdown/npm metadata、Docker/manual E2E 和仅服务旧 Node CLI 的 helper；不保留双实现。
- [x] 重写 README、AGENTS、Trellis backend/frontend N/A spec 为 Rust 真相，并记录本 task 取代旧 TypeScript bootstrap/aggressive 方案。
- [x] 新增根 `install.sh`：源码路径构建并安装；hosted 路径按 OS/arch 下载 archive + `.sha256`，支持 `NLAB_RELEASE_BASE_URL`、`NLAB_INSTALL_CA_CERT`、`NLAB_INSTALL_DIR`。
- [x] 新增 `scripts/package-release.sh`、`scripts/serve-release.sh`、`scripts/serve-release.py` 和 `release/install.sh.in`；静态站点路径为 `nlab-node-env-init/install.sh`。

## Phase 9 — 质量门禁与 Trellis 收尾（AC-09）

- [x] 重新运行最终 `cargo fmt --check`、clippy、全量单测、release build、release binary help/version。
- [x] 重新运行 installer shell/Python syntax、artifact/SHA-256 静态契约、`git diff --check` 与 Rust-only 静态审计。
- [x] 完成 `trellis-check` 复核、任务 context validate 与全量 diff/dirty-state 审查。
- [ ] 加载 `trellis-finish-work`，按其要求完成任务收尾；不运行用户拥有的 E2E。

## User-owned E2E Handoff

交付时提供但不执行：

- `cargo build --release` 与 `./target/release/nlab-node-env-init`；
- `NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin sh ./install.sh`；
- `./scripts/package-release.sh https://localhost:<port>/nlab-node-env-init/releases`、`./scripts/serve-release.sh <port>` 以及 HTTPS curl/install 命令；
- conservative/aggressive 场景、Rosetta、Homebrew dependent refusal、partial Vite+ globals 的风险回传格式（exit code + report）。
