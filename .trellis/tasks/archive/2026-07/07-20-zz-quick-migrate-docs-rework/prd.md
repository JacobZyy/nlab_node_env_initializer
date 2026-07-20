# zz 快速迁移与文档重构

## Goal

在现有原生 Rust CLI 中增加面向项目的交互式 `zz` 快速迁移入口，把团队约定的 Node、pnpm 与 pnpm build-script 授权固化进仓库；同时重写文档的信息架构，使首页、Why、快速开始和详细配置围绕“团队与本机工具链版本漂移”这一核心问题展开。

## Requirements

### R1. CLI 入口与兼容边界

- 保留无参数根命令的机器初始化流程及 `--help/-h`、`--version/-V` 行为。
- 新增唯一位置入口 `nlab-node-env-init zz`；其他位置参数、额外参数和业务 flags 仍作为 usage error 返回 `2`。
- `zz` 仅支持 TTY 交互；无 TTY 时不得 mutation，并返回业务失败。
- 不引入 npm launcher、JavaScript wrapper 或新的分发形态。

### R2. 项目 Node/pnpm 契约

- Node 提供四组预置：`16.19.0`、`20.11.0`、`22.21.0`、`24.15.0`，另可输入 exact semver 自定义版本。
- 每组预置复用现有固定矩阵的推荐 pnpm；自定义 Node 按已支持矩阵给出推荐 pnpm，用户仍可输入 exact semver 自定义 pnpm。
- 在当前工作目录更新或创建 `.nvmrc`，内容为所选 Node exact version 与尾换行。
- 当前目录的 `.node-version` 必须成为指向 `.nvmrc` 的相对 symlink；正确链接保持幂等，普通文件、错误或 broken symlink 仅在计划中明示后替换，目录等不安全目标拒绝处理。
- 当前目录必须已有合法且根节点为 object 的 `package.json`；只更新 `packageManager` 为 `pnpm@<exact-version>`，保留其他字段，不新增 `engines.pnpm`。

### R3. pnpm build-script 授权

- `zz` 通过项目声明选择的精确 pnpm 执行本地安装；pnpm 10.1+ 的首次发现安装以关闭 strict failure、但仍记录 pending builds 的方式执行；缺少 `approve-builds` 的 pnpm 10 `<10.1.0`（含 prerelease）在 mutation 前拒绝。
- pnpm 10.1+ 随后在本地 TTY 调用交互式 `approve-builds`，由用户逐项决定，禁止默认全放行，禁止写 `dangerouslyAllowAllBuilds`，禁止对不支持的 pnpm 10.12.4 使用 `--all`。
- 授权后以 frozen install 复验；生成的 package manager policy、lockfile 与项目声明由用户随仓库提交，服务端只需 exact pnpm frozen install，不再交互授权。
- pnpm 7/9 无 approve-builds 阶段，只执行正常安装与 frozen 复验。
- 所有外部命令经统一 `Runner`，继承终端输出；不得拼接 shell command。

### R4. 交互、安全与结果

- 所有目标文件在首次 mutation 前完成读取、JSON/semver、文件类型及链接目标预检。
- 展示精确文件变化、安装/授权动作及服务端后续命令后再次确认；首次拒绝退出 `0` 且零 mutation。
- 项目文件采用同目录原子替换、并发内容 guard 与权限保留；只允许操作当前项目根的三个固定目标。
- 外部安装或授权失败时捕获为普通业务错误，清楚报告已完成的声明和未完成步骤，不 panic、不宣称能回滚 package manager 已生成的内容。
- 日志不得读取或输出 npm registry 凭据。

### R5. 文档信息架构

- 首页先回答产品解决何种问题，再给最短路径；核心叙事是团队仓库声明与开发者本机 Node/pnpm 版本不一致导致的安装、构建和全局 CLI 漂移。
- 新增 Why 页面，解释 Node、package manager、全局 CLI 与 registry 四类相互独立的漂移；只引用当前实现能够兑现的能力。
- 快速开始以现有安装页为唯一入口，补充机器初始化和进入项目执行 `nlab-node-env-init zz` 的完整最短路径。
- 新增详细配置页，说明四组预置、自定义输入、三个文件变化、symlink 冲突规则、pnpm 7/9 与 10+ 的 build approval 差异及服务端 frozen install。
- 更新 VitePress nav/sidebar、README 与 CLI 帮助；不改变既有 dist/installer/CDN 汇装契约。
- 根目录未跟踪的 `toolchain-intro.html` 仅作内容参考，不修改、不发布、不纳入提交。

## Acceptance Criteria

- [x] `nlab-node-env-init zz` 可交互选择四组预置或自定义 Node，再选择推荐或自定义 pnpm。
- [x] 成功后 `.nvmrc`、`.node-version -> .nvmrc`、`package.json#packageManager` 与 pnpm policy/lockfile 形成可提交的项目契约。
- [x] pnpm 10.1+ 只在本地交互批准 pending builds，pnpm 10 `<10.1.0` 零 mutation 拒绝，服务端文档命令无需交互；无 `--all` 或 `dangerouslyAllowAllBuilds` 默认旁路。
- [x] 取消、非法 JSON/semver、不安全目标和命令失败均有单测，且在边界内无意外 mutation。
- [x] 根初始化、help/version 与未知参数的既有测试继续通过；新增 binary-level `zz` 契约测试。
- [x] 首页、Why、快速开始、详细配置、README 与导航内容一致，构建产物契约不变。
- [x] Rust fmt/clippy/test/build 与 Node test/check/build 门禁通过；Docker/manual E2E 留给用户执行。

## Notes

- 用户已明确授权创建 Trellis task 并持续执行至完成；本任务的规划 review gate 由本轮 artifact 自审与 `task.py validate` 代替再次等待确认。
- 本任务不改发布版本号，也不引入新的网络源或凭据处理。
