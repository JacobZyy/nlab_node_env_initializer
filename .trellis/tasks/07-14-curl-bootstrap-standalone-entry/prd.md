# curl 冷启动与独立可执行入口

> 状态：已恢复规划。实现前必须补齐并评审 `design.md`、`implement.md`；当前仍不得执行 `task.py start`。

## 1. 背景与问题

当前发布入口为：

```bash
npx @zz-yp/nlab_node_env_initializer@<version>
```

该入口依赖机器已存在 Node/npm；但本工具职责包含从空环境初始化 Node/pnpm，形成启动依赖闭环：用户为安装 Node，必须先拥有 Node。

当前交付物 `dist/index.mjs` 是 Node 22+ ESM bundle，`src/index.ts` 使用 `#!/usr/bin/env node`，因此只在外层增加 `curl | bash`、内部继续调用 `npx`，不能解决问题。

## 2. 目标

提供不依赖预装 Node、npm、pnpm 或 Bun 的冷启动入口，使 macOS/Linux 空机器仅凭系统 shell、`curl` 和基础解压/校验工具即可启动现有 `nlab-node-env-init` 主流程。

保留 `npx` 作为已有 Node 环境的备用入口；不得新增 subcommand、alias 或第二套业务流程。

## 3. 已确认事实

- CLI 继续只暴露一个根命令 `nlab-node-env-init`。
- 现有 Node 版入口与 npm package 可以保留，不要求破坏已有调用方式。
- cold bootstrap 必须在主 CLI 启动前完成，因此 CLI 内部 `--proxy` 不能帮助下载第一段 bootstrap/二进制。
- `curl | bash` 会使 stdin 来自管道；现有交互判断依赖 `process.stdin.isTTY`，bootstrap 必须显式恢复 `/dev/tty`，同时兼容无 TTY 的非交互环境。
- bootstrap 只能负责平台识别、下载、完整性校验和启动；环境诊断、计划确认、backup、mutation、verify、rollback 继续由现有 CLI 负责。
- 2026-07-15 本机 spike 已证明 Bun 1.3.14 可从同一 `src/index.ts` 交叉编译四种目标；完整 fake conservative E2E、root flags、错误码及 `/dev/tty` 交互均通过。
- Bun standalone 构建必须禁用运行时 `.env`/`bunfig.toml` 自动加载；bootstrap 启动时还需清除会绕过 bundled entry 的 `BUN_BE_BUN`。
- Node 22 SEA 仍只支持 CommonJS；Node 25.5+ 已支持 ESM 与内置 `--build-sea`。Node SEA 保留为未来构建方案，不做首版运行时 fallback。
- Bun 输出在最终签名前不满足严格 codesign 校验；macOS 资产必须签名、验证后再计算发布 checksum。
- 详细证据见 `research/standalone-bootstrap-spike.md`。

## 4. 需求

### R1. 冷启动入口

- 提供版本固定的 HTTPS `run.sh` URL，可通过 `curl` 获取并执行。
- 目标机器没有 `node`、`npm`、`npx`、`pnpm`、`bun` 时仍能启动 CLI。
- 默认推荐 versioned URL；是否额外提供可变 `latest` URL 留待规划阶段确认。
- 每个 versioned `run.sh` 必须嵌入同版本平台资产名与最终 SHA-256，禁止运行时信任同源下载、但未另行认证的 checksum 内容。

### R2. 独立发布物

- 至少覆盖现有产品范围：macOS/Linux、x64/arm64。
- bootstrap 根据 `uname` 白名单选择平台资产；未知平台必须失败，不猜测下载目标。
- 独立可执行物与 npm package 必须复用同一套 TypeScript 业务入口，不复制 conservative/aggressive 流程。
- 首版采用已通过 compatibility spike 的 Bun standalone；四个平台资产必须从同一 `src/index.ts` 构建，不新增第二套入口源码。
- 构建必须使用固定 Bun 版本，并禁用 standalone 对用户 `.env`、`bunfig.toml` 的自动加载。
- standalone 构建或验证失败时阻断该版本发布；不得在用户机器静默回退到临时 Node/npm 下载链路。

### R3. 安全边界

- bootstrap 不写 shell rcfile、不修改 PATH、不安装 package manager、不删除旧环境。
- 二进制必须使用固定版本和 `run.sh` 内嵌 SHA-256 校验；校验失败不得执行。
- 禁止 `curl -k`、`eval`、动态拼接非白名单下载地址和静默回退未校验资产。
- 使用权限受限的临时目录；成功、失败和信号退出均清理临时文件，并透传 CLI 退出码。
- curl 续传使用私有 `.partial` 文件；最终失败由 trap 显式清理，不同时使用互斥的 `--continue-at` 与 `--remove-on-error`。
- checksum verifier 按 `sha256sum`、`shasum -a 256`、`openssl dgst -sha256` 探测；全部缺失时失败，不跳过校验。
- 启动 standalone 前清除 `BUN_BE_BUN`；所有用户参数仅通过 `"$@"` 转发，禁止 `eval`。
- macOS binary 签名要求、checksum 发布和内部制品权限需在正式 design 中确定。

### R4. 交互与参数透传

- 交互启动时为 CLI 提供真实 TTY，保证 `@clack/prompts` 可用。
- 无 TTY 时不得伪造交互；用户必须显式提供现有非交互 flags。
- `bash -s -- <args>` 后的参数必须原样、安全地传给唯一根命令。
- `--help`、`--version`、取消、usage error 和业务失败退出码保持与 npm 入口一致。

### R5. 网络与代理

- bootstrap 脚本及平台资产应部署到空机器可访问的内部 HTTPS 静态制品源，避免依赖 npm 或 GitHub 完成第一跳。
- bootstrap 继承标准 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 环境变量。
- 文档必须说明：CLI `--proxy` 只能覆盖启动后的请求，无法补救第一段 `curl` 下载。
- 下载应支持有限重试、失败中止和临时文件续传策略；不得把部分文件当成功资产。

### R6. 兼容入口

- `npx @zz-yp/nlab_node_env_initializer@<version>` 保留为已有 Node 环境备用入口。
- curl 与 npx 两种入口运行同一版本时，CLI flags、计划语义、安全门禁、日志和退出码保持一致。
- README 最终明确 cold-start 主入口与 npx 备用入口的适用场景。

## 5. 验收标准草案

- [ ] AC-01：移除 PATH 中的 Node/npm/Bun 后，curl 入口仍能显示 `--help`、`--version` 并进入 CLI 主流程。
- [ ] AC-02：macOS arm64/x64、Linux arm64/x64 能选择并运行正确资产；未知 OS/arch 明确失败。
- [ ] AC-03：篡改 binary 或 checksum 后必须在执行前失败，且不修改用户环境。
- [ ] AC-04：`curl | bash` 下交互 prompt 能从真实 TTY 读取；无 TTY 时按非交互规则失败或执行。
- [ ] AC-05：全部 CLI flags 和退出码从 bootstrap 无损透传。
- [ ] AC-06：bootstrap 下载失败、部分下载、校验失败、用户取消后均清理临时文件。
- [ ] AC-07：curl 与 npx 入口执行同一版本时，生成相同计划并复用现有资产门禁、事务与回滚逻辑。
- [ ] AC-08：bootstrap 本身不调用 `npx`，不要求预装 Node/Bun，不产生 shell/PATH 持久化副作用。
- [ ] AC-09：现有 `pnpm typecheck`、`pnpm lint:fix`、`pnpm test:run`、`pnpm build` 和 Docker E2E 继续通过，并增加 standalone/bootstrap 隔离 E2E。
- [ ] AC-10：standalone 不读取调用目录的 `.env`/`bunfig.toml`；bootstrap 清除 `BUN_BE_BUN`，不能被切换成通用 Bun CLI。
- [ ] AC-11：macOS 最终资产通过选定签名策略的 `codesign --verify`，checksum 在签名后生成并嵌入 versioned `run.sh`。

## 6. 暂不包含

- 不重写 conservative/aggressive 业务流程。
- 不用 shell 复制现有 TypeScript 逻辑。
- 不新增 subcommand、alias 或旧入口兼容副作用。
- 不在用户机器下载临时 Node/npm 作为运行时 fallback。
- Windows native 支持暂不纳入。
- Alpine/musl 是否纳入首版，留待后续范围确认。

## 7. 待决问题

1. 内部静态制品托管位置、访问控制及稳定域名。
2. 首版 Linux 范围是否只支持 glibc，还是同时发布 musl assets。
3. macOS codesign/notarization标准及证书来源。
4. 是否只提供 versioned URL，还是额外提供可变 `latest` URL。
5. 首版实现是否包含真实制品上传，还是只生成可上传 release bundle 与本地/fixture E2E。

## 8. 后续恢复入口

恢复本任务时先读取本文件，再补齐 `design.md` 与 `implement.md`；解决待决问题并完成用户评审后，才允许执行：

```bash
python3 ./.trellis/scripts/task.py start 07-14-curl-bootstrap-standalone-entry
```
