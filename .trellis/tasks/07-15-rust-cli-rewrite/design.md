# Design：Rust 双模式原生 CLI

## 1. 设计结论

本次不是把 TypeScript 文件逐个翻译成 Rust，而是按两份流程文档重建一条清楚的数据流：

```text
parse -> preflight/detect -> choose -> immutable plan -> confirm
      -> mode execution -> fresh cleanup inventory -> authorize
      -> bounded cleanup -> report/exit
```

硬边界如下：

- `nlab-node-env-init` 是唯一 binary，也是唯一命令；无 subcommand、alias、JS launcher 或 npm wrapper。
- `app` 只编排；模式模块只写顺序；inventory 只陈述事实；plan 只保存将做之事；mutation helper 不自行决定业务范围。
- 所有外部命令走一个 `Runner`；所有 HOME 文件操作都从显式 `HomePaths` 出发。单测不能因宿主机器恰有 brew/nvm/fnm 而改变结果。
- 不移植旧通用 transaction plan、journal replay、asset cache、download queue。它们不是两份新流程的业务要求，且会重造耦合。
- 不承诺 destructive cleanup 可回滚。可逆文件修改使用原子写和窄范围备份；provider uninstall 与 recursive delete 只报告直接结果。

## 2. 交付形态与 crate

- 新建单一 Cargo package，package/bin 名均为 `nlab-node-env-init`，edition 2024。
- 初始 crate version 沿用当前 `2.0.2`；版本发布策略不在本任务内。
- 提交 `Cargo.lock`；release binary 为业务交付物，`install.sh` 为唯一安装入口。
- 不建立 workspace、多 crate、FFI、动态插件或 platform package。
- 支持 macOS/Linux 的 `x86_64`、`aarch64`；其他 OS/arch 在 mutation 前报错。

生成的静态站点目录固定为：

```text
release-site/
└── nlab-node-env-init/
    ├── install.sh
    └── releases/2.0.2/
        ├── nlab-node-env-init-darwin-arm64.tar.gz
        ├── nlab-node-env-init-darwin-arm64.tar.gz.sha256
        ├── nlab-node-env-init-darwin-x86_64.tar.gz
        ├── nlab-node-env-init-darwin-x86_64.tar.gz.sha256
        ├── nlab-node-env-init-linux-arm64.tar.gz
        ├── nlab-node-env-init-linux-arm64.tar.gz.sha256
        ├── nlab-node-env-init-linux-x86_64.tar.gz
        └── nlab-node-env-init-linux-x86_64.tar.gz.sha256
```

正式用法：

```bash
curl -fsSL https://<host>/nlab-node-env-init/install.sh | sh
```

`install.sh` 只安装，不启动交互流程。默认安装至 `~/.local/bin/nlab-node-env-init`；`NLAB_INSTALL_DIR` 可供本地隔离测试。

同一脚本有两条窄路径：

- 源码仓库路径：若脚本相邻目录存在本项目 `Cargo.toml`，执行 `cargo build --release`，原子安装 `target/release/nlab-node-env-init`。本地基础测试即：

  ```bash
  NLAB_INSTALL_DIR=/tmp/nlab-bin sh ./install.sh
  /tmp/nlab-bin/nlab-node-env-init
  ```

- 静态下载路径：无源码时按 OS/arch 从 `${NLAB_RELEASE_BASE_URL}/2.0.2/` 下载 archive 与 `.sha256`。生成的安装脚本将正式 base URL 写入一处；运行时可用同名变量覆盖。`NLAB_INSTALL_CA_CERT` 只用于本地自签 HTTPS 的 curl 信任链。

故线上不能只留一个孤立 `install.sh`：四个平台 archive 与 checksum 必须由同域静态目录或脚本所指 GitLab/S3 提供。把所有 binary 内嵌进 shell 会令文件巨大且每次下载无谓，故不取。

可选的线上路径复验由两个 helper 完成：

1. `scripts/package-release.sh <release-base-url>`：构建当前宿主 release binary，生成上述 site tree 中当前平台 artifact、SHA-256 与 `install.sh`。
2. `scripts/serve-release.sh <port>`：以 OpenSSL 生成含 `DNS:localhost` 的短命自签证书，再用 Python 标准库只读托管 `release-site/`。

用户另开终端执行：

```bash
./scripts/package-release.sh https://localhost:8443/nlab-node-env-init/releases
./scripts/serve-release.sh 8443

curl --cacert .local-release/localhost.crt \
  https://localhost:8443/nlab-node-env-init/install.sh \
  -o /tmp/nlab-node-env-init-install.sh

NLAB_INSTALL_CA_CERT="$PWD/.local-release/localhost.crt" \
NLAB_INSTALL_DIR=/tmp/nlab-node-env-init-bin \
sh /tmp/nlab-node-env-init-install.sh

/tmp/nlab-node-env-init-bin/nlab-node-env-init
```

不用 `curl -k`；首个 curl 与 installer 内部下载都显式信任同一 localhost 证书。正式域名托管、上传、跨平台编译与签名不在本任务。

依赖取最小集合：

| crate | 用途 |
| --- | --- |
| `serde` / `serde_json` | 外部 JSON 一次解码 |
| `semver` | exact version 校验与最高版本选择 |
| `tempfile` | 运行时短命 fixture 与单测 HOME |

参数、交互提示、文本扫描、PATH 解析、递归目录访问、原子 rename 均用标准库；不引入 clap/dialoguer、async runtime、HTTP client、DI framework、progress framework 或通用 filesystem mock。

## 3. 模块与依赖方向

```text
src/
├── main.rs              # help/version parse、production adapters、exit code
├── lib.rs               # 测试可调用的 run boundary
├── cli.rs               # 无业务参数、交互选择与两次确认
├── app.rs               # composition root
├── error.rs             # AppError / ExitKind / safe summary
├── model.rs             # snapshot/plan/inventory/outcome 数据
├── command.rs           # Runner、CommandSpec、SystemRunner
├── platform.rs          # HomePaths、PATH candidates、OS/arch
├── context.rs           # 显式 runner/prompt/HOME/env 注入
├── fs.rs                # atomic edit、precondition、safe removal
├── shell.rs             # shell block 纯变换与旧引用定位
├── nrm.rs               # nrm state decode/config commands
├── inventory.rs         # manager/runtime/provider/global/reference fresh facts
├── conservative.rs      # 两阶段显式编排
├── aggressive.rs        # 四阶段显式编排
├── cleanup.rs           # target validation/execution/partial result
└── tests/cli.rs         # binary-level args/help/version/exit tests
```

依赖只由上向下：`main -> app -> modes -> inventory/cleanup/shared primitives`。`inventory` 不依赖 mode，`cleanup` 不读取 CLI flags，`output` 不执行命令。模式间不得互相调用；无 manager 的 interactive conservative 只在 `app` 选择阶段改投 aggressive。

## 4. 系统边界

### 4.1 Command runner

核心契约：

```text
CommandSpec
  program: OsString
  args: Vec<OsString>
  cwd: Option<PathBuf>
  env_overlay: ordered map
  output: Capture | Inherit

CommandResult
  exit_code
  stdout/stderr（Capture 时）

Runner::run(CommandSpec) -> io/result
```

- machine-readable probe 使用 `Capture`；耗时 installer/uninstall 可使用 `Inherit`。
- runner 不接受拼好的 shell command。nvm 必须用固定 bash script，用户路径/版本经 env 或位置参数传入，绝不字符串插值。
- fake runner 按完整 `CommandSpec` 匹配 fixture、记录顺序并返回结果，可断言“只发一条批量命令”。
- command error 只保留 exit code 与脱敏后的末行摘要；proxy 环境值永不进入命令展示或错误报告。

### 4.2 Runtime context

`AppContext` 显式持有：

- `runner`
- 启动时复制的 environment map
- `HomePaths { home, temp_root, cwd }`
- prompt reader/writer
- terminal capability

文件模块直接操作 temp HOME 下的真实 filesystem；这比复制完整虚拟 FS 更小，也能真实覆盖 symlink、permissions、rename 与 concurrent-content guard。

### 4.3 外部 payload

每种 payload 只在 inventory 边界解码一次，再传 typed facts：

- npm global list/root
- pnpm global list/manifest
- Bun manifest
- Homebrew formula list/info/uses
- Vite+ global list
- process/cron/reference output

上游新增字段一律容忍；判据所需字段缺失才产生 typed diagnostic，不在 output 或 mode 内二次 parse。

## 5. CLI、确认与退出

### 5.1 选择规则

- 第一版无业务参数；仅接受空 argv、`--help/-h`、`--version/-V`。位置参数或任何其他 option 返回 usage error `2`。
- 空 argv 必须连接 TTY；否则提示“第一版仅支持交互运行”并返回 `1`。
- 先用编号提示选择 conservative/aggressive；conservative 下若 nvm/fnm 都存在，再编号选择其一。
- conservative 无 manager 时，明确询问是否转 aggressive；拒绝则无 mutation，返回 `0`。
- 提示器用 `std::io`，将 reader/writer 抽出供单测，不增加 CLI framework。

### 5.2 两次授权

1. 首次 preview：在任何安装、文件写入前展示将做之事。拒绝则机器不变，exit `0`。
2. cleanup preview：安装/配置结束后重新扫描旧环境，逐项展示准确 path/formula/global/reference/丢失项。拒绝则不清旧环境，不回滚新安装/配置，报告 incomplete，exit `1`。

两模式皆只以第二次明确交互确认为清理授权。未知 provider 只报告；需要收敛却仍未知时最终失败。

### 5.3 退出码

- `0`：成功，或首次 preview 被用户取消且未 mutation。
- `1`：业务/core install/config failure、拒绝后续 cleanup、残留未知 provider、partial cleanup。
- `2`：位置参数或不支持的 option。
- signal/IO panic 不作业务包装；production main 保证普通错误打印一次，无 Rust backtrace 噪声。

## 6. 共同探测模型

`EnvironmentInventory` 只用于当前阶段事实；进入 globals/cleanup 阶段必须各自 fresh detect。主要事实类型：

```text
ManagerFact       kind, executable, root
RuntimeFact       provider, version, node/npm paths, global prefix
PnpmProviderFact  kind, pnpm/pnpx path+realpath, version, owner, globals
GlobalFact        name, exact version?, source kind, provider, bins, rebuildability
FormulaFact       name, version, prefix, relevant files, installed dependents
ReferenceFact     source, location/line/task, matched absolute runtime
CleanupTarget     kind, exact path/formula/package, evidence, impact, validation
```

- facts 保留原始来源供报告，但 path 去重以 normalized absolute path + realpath 为键。
- Proto 不生成任何 fact；探测函数不得访问 `~/.proto`。
- PATH 用 `std::env::split_paths` 遍历全部 entry；并结合 manager roots、PNPM_HOME、Homebrew metadata，不能以单次 `command -v` 代替 inventory。
- 只扫描文档列出的 known roots；无递归整 HOME/磁盘。

## 7. 保守模式

### 7.1 安装 plan

常量只在 `model.rs` 定义一次：

```text
14.21.3 -> pnpm 7.4.1  -> npm-global
16.19.0 -> pnpm 7.4.1  -> npm-global
20.11.0 -> pnpm 9.7.0  -> Corepack if owned, else npm-global
22.21.0 -> pnpm 10.12.4 -> Corepack if owned, else npm-global
24.15.0 -> pnpm 10.12.4 -> Corepack if owned, else npm-global
```

计划只记录目标，不在 preview 阶段猜执行结果。preflight 检查 selected manager 可执行、固定 mirror manifest/registry 可达、目标命令能力；不保留旧 asset cache，也不下载不会被 manager 使用的重复 archive。

### 7.2 精确 manager adapter

- fnm：`fnm install <version>`，env 设 `FNM_NODE_DIST_MIRROR`；目标命令用 `fnm exec --using <version> -- <command...>`。
- nvm：固定 `bash -lc` script source `$NVM_DIR/nvm.sh --no-use`，版本和后续 argv 通过 env/`bash -s --` 传入；Node mirror 设 `NVM_NODEJS_ORG_MIRROR`。
- 不调用当前 PATH 的 npm/corepack/pnpm。

每个 pair：补 Node -> fresh inspect target Node -> decide provider -> reconcile conflict -> install exact pnpm -> direct exact version readback。任一步失败即停，不进入 provider cleanup；已装好的前序 pair 保留并报告。

Corepack ownership 是纯判据：目标 Node 下 `corepack` 可运行，且 `pnpm`、`pnpx` 的 symlink/realpath 都归属该 Node 的 Corepack shim。只有命令存在不算 active。Corepack 不可用时，明确禁用其 shim 并回退目标 Node 的 npm-global pnpm。

### 7.3 pnpm provider cleanup

安装成功后 fresh detect 全部 provider，并用实际 pair result 构造 retain set；不得根据当前 PATH 重猜：

- retain：五个目标 pair 选定 provider，以及其他 Node 的 Corepack/npm-global。
- remove：Homebrew pnpm、recognized standalone/PNPM_HOME、目标 pair 冲突 provider、其他有正式 uninstall 的 known provider。
- report-only：归属未知或安全校验不通过者。

展示 path/realpath/version/node-or-prefix/action/affected globals 后确认。执行时 provider failure 继续；最后再次 fresh detect，任何应删残留或 unknown fact 均 exit 1。

## 8. 激进模式

### 8.1 阶段一：安装

1. 只检查 canonical `$VP_HOME/bin/vp`；可运行即复用。
2. 否则 `curl` 下载 `https://vite.plus` 到 0700 temp file，再以 `bash <file>` 执行；不 pipe、不 pin 版本。清除 `VP_VERSION/VP_LOCAL_TGZ/VP_PR_VERSION`，透传 session proxy，并对 installer、shim、global install、pnpm fixture 统一注入 `NPM_CONFIG_REGISTRY` 与 `npm_config_registry=https://registry.npmmirror.com/`；Node 下载用 `VP_NODE_DIST_MIRROR=https://npmmirror.com/mirrors/node/`。
3. `vp env setup`，在无项目声明的 temp cwd 触发上游 default Node；调用 canonical node 取得版本。
4. `vp install -g pnpm` 安装 default pnpm；调用 canonical pnpm 取得版本。
5. 五个 Node 分别用 `vp env install <version>` 预装。
6. 三个 pnpm 分别在仅含 package-manager declaration 的短命 fixture 中调用 canonical pnpm 预热；fixture 随即删除，不写 pair mapping。
7. `vp install -g nrm`。

macOS arm64 的 Node 14 沿用必要的 Rosetta/x64 技术适配：以已安装 Vite+ 同版本 x64 CLI 预装 Node 14 x64；仅此目标走 `arch -x86_64`，其余目标保持 arm64。Rosetta/匹配 CLI 不可用即核心安装失败。

以上任一核心动作非零即停止；无额外“全量最终验证阶段”，只使用每条命令的直接结果与必要 version readback。

### 8.2 阶段二：配置

- 解码 nrm effective list/current；识别 `.nrmrc` 中覆盖 built-in `taobao` 的 custom item。
- `zz` 缺失或 URL 错：先按需 `nrm del zz`，再 `nrm add zz https://rcnpm.zhuanspirit.com/`。
- custom `taobao` 冲突：`nrm del taobao`；不执行 `nrm add taobao`。
- `nrm use taobao`，直接读取 registry，必须为 `https://registry.npmmirror.com/`；`zz` 只保留为可选 source，不恢复为 current。
- 对 zsh/bash/profile/fish 运行纯文本 transform：移除旧 Vite+ managed block，再把唯一 block 追加末尾；此时保留 nvm/fnm/PNPM_HOME/旧 tool-specific PATH。

shell 原子写前记录原 bytes、mode 与 symlink state；写入前再次比较初读 bytes，变化则拒绝覆盖。阶段二失败时只恢复仍保持 expected-written-content 的 shell 文件；nrm 由外部命令管理，无法证明其字节归属时不回写 `.nrmrc`，也不撤销已安装 Vite+/runtime/package。

### 8.3 阶段三：Vite+ globals

阶段入口 fresh inventory：所有 nvm/fnm runtime、Homebrew `node/node@*`、PNPM_HOME globals、Bun globals。直接使用各 provider 的 runtime/binary 或 manifest，不依赖当前 PATH 顶层命令。

候选生成是纯函数：

- 排除 `npm/corepack/pnpm/nrm`。
- name 必须是合法 npm package name；version 必须是 exact semver。
- 同名按 semver 取本机最高版，保存全部 origin/version/bin。
- registry exact package 可构造 `<name>@<version>`；git/file/link/workspace 或信息不足者为 non-reconstructable，只报告。
- 稳定排序后，在无任何项目版本声明的 temp cwd 只执行一次：`vp install -g <all specs...>`。
- 候选为空时不发 install 命令，仍可读取已有 Vite+ globals 生成空结果。
- 无论 bulk exit 0/非零，都执行一次 `vp list -g --json`；decoder 只要求 `name/version`，容忍额外字段。
- readback 中 exact name/version 命中即成功；缺失、version mismatch、未调度均失败。不重试，不阻断 cleanup。

### 8.4 阶段四：cleanup

再次 fresh detect shell、manager/provider、Homebrew formula、PNPM_HOME、全部 Bun globals、known runtime references，并关联阶段三失败 package。preview 必须显示 exact path、formula/version、`brew uses --installed` 依赖方、reference location 及将丢失的 package；授权后方可删除。

固定动作：

- shell：只移除识别出的 nvm/fnm/PNPM_HOME/tool-specific PATH；保留 Vite+ block、generic Homebrew PATH；不读 Proto。
- nvm：删除 fresh detected 且校验通过的 NVM root；Homebrew provider 另用 `brew uninstall`。
- fnm：launcher 逐文件或专用目录；data root、`fnm_multishells` 各自校验并删；Homebrew/Cargo 分别用正式 uninstall。
- Homebrew：基于 installed formula metadata/file list 找实际提供旧 toolchain 命令的 formula；先展示 `brew uses --installed`，执行 `brew uninstall <formula>`，禁用 ignore-dependencies/手删 Cellar/cleanup/autoremove。
- PNPM_HOME：只删已确认 global manifest、virtual store、global bin 和 standalone launcher；有未知内容则保留未知内容/目录并报 partial；保留通用 store/cache。
- references：只报告，不改写、不停进程。
- Bun：对阶段三检测到的所有 globals 执行 `bun remove --global <package>`，无论迁移成功；保留 Bun runtime。

单项失败继续，最终 partial exit 1；不设 fresh full verification 门禁，不宣称回滚。

## 9. Path 与文件安全

recursive delete 必须同时满足：

1. target 来自当前阶段 fresh fact，而非用户任意字符串或初始 snapshot；
2. normalized absolute path 位于 real HOME 内，且不是 HOME；
3. 从 HOME 到 target 的每个现存 component 以 `symlink_metadata` 检查，危险 symlink chain 拒绝；
4. canonical target 仍在 HOME 内；
5. kind-specific marker 成立（nvm、fnm data、multishell、PNPM_HOME global layout 等）；
6. shared parent（`~/.local/bin`、`~/.cargo/bin`、state/cache root）永不递归删，只删精确 child/file。

HOME 外 provider 只通过其管理器命令卸载。不存在 target 记为 already absent；结构不符记为 skipped unsafe，而非成功删除。

shell mutation 采用同目录 temp + fsync/permission preserve + atomic rename。cleanup transform 只删除已匹配行/block；若无法证明整段归属，保留并报告 reference。

## 10. Proxy 与网络

- 第一版不解析 proxy 参数；仅从启动环境复制 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及其小写形式给 subprocess。
- 不写 shell/npm 配置；不打印这些环境值。命令展示只标记“继承 proxy”，不展开 URL 或凭据。
- HTTP 只借系统 `curl`：fixed args、显式 connect/max timeout、retry、temp output。避免再造 HTTP/cache/download abstraction。
- conservative preflight 只验证所需 mirror manifest/registry endpoint 和命令能力；实际安装下载与校验由 nvm/fnm/npm/Corepack 命令负责。
- aggressive installer/shim 自行下载；CLI 只设置 proxy、`VP_NODE_DIST_MIRROR` 和 npm registry env，并检查直接 exit。

## 11. 错误、报告与回滚边界

错误分三类：

- `Fatal`：无法继续的选择、核心安装、配置或 payload error；停止后续阶段。
- `ItemFailure`：单个 cleanup/global target 失败；收集并继续。
- `Unsafe/Unknown`：不执行 mutation，报告并使需要收敛的模式 exit 1。

每个阶段返回 typed `StageOutcome`；final report 由 outcomes 渲染，不从日志文案反推状态。普通输出只说“做了什么/未做什么/何处失败”；第一版没有 verbose 开关，也不显示 proxy 值。

无全局 rollback engine：

- conservative 前序 pair 安装不因后序失败卸载。
- aggressive 核心安装不因后续配置/cleanup 失败卸载。
- 可逆 shell 文件仅在 cleanup 前、且内容仍为本次写入值时尝试恢复；nrm 外部状态不作字节级回滚。
- cleanup 开始后逐项提交，失败继续；已删除数据不恢复。

## 12. 单元测试策略

测试以行为矩阵而非行数百分比为门禁：

- 每个非平凡纯函数在同模块 `#[cfg(test)]` 覆盖；binary flags/exit 用 `tests/cli.rs`。
- fake runner 精确断言 program/argv/cwd/env/order/output policy，并默认拒绝未声明命令。
- filesystem 测试全部使用 `TempDir` HOME；显式移除真实 proxy/HOME/PATH 影响。
- 不执行真实 curl/brew/cargo/nvm/fnm/vp/bun/npm/corepack。

重点回归：

- 空 argv/help/version/unknown/positional 与 exit 0/1/2；交互 mode/manager/两次确认。
- 固定矩阵、manager exact execution、Corepack realpath ownership、pair failure stops cleanup。
- PATH 多候选、nvm/fnm/Homebrew/PNPM_HOME/@pnpm/exe inventory 与 retain/remove/unknown plan。
- shell block idempotence、concurrent change、symlink、mode preserve、old-line narrow removal。
- 标准 proxy 环境继承与错误输出脱敏。
- independent Node/pnpm preinstall；default Vite+；nrm built-in taobao/custom zz。
- all-provider global decode、exact semver highest、non-reconstructable、stable ordering。
- 唯一 bulk `vp install -g`、nonzero still list、JSON extra fields、version mismatch/unattempted。
- fnm launcher/data/multishell safe target、Homebrew/Cargo commands、PNPM_HOME unknown preservation、all Bun globals removal。
- bounded reference scan、cleanup continuation、partial report 与 exit。

## 13. 仓库迁移

采用一次 cutover，不维持双实现：

1. 先建立 Cargo crate 与 Rust tests。
2. Rust gates 全过后，删除 `src/**/*.ts`、`test/**/*.test.ts`、package/pnpm/tsdown/Vitest/ESLint/tsconfig 等 Node build/test 资产。
3. 保留两份源需求文档；重写 README、AGENTS、Trellis backend spec 为 Rust 真相。
4. 增加 `install.sh`、`scripts/package-release.sh` 及 localhost HTTPS server helper；正式 host 只留一处 release base URL。
5. 删除只适用于旧 Node CLI 的 Docker/manual E2E；新 Rust E2E 由用户自行执行，本任务不运行。
6. 逐一审计 scripts：仅为旧 Node CLI 构建/本地 reset 服务的 TS 文件删除；独立 shell 工具不因语言迁移误删。

无数据库/格式 migration，无旧 binary compatibility shim。回退只能由 Git 恢复旧提交；运行过 destructive cleanup 后，代码回退也不能恢复用户已删环境，此风险必须在 preview 明示。
