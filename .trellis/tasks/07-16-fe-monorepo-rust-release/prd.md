# 构建 FE monorepo 与 Rust 发布流水线

## Goal

将现有单根 Rust CLI 扩为同仓交付体系：以 VitePress 提供 Node 侧文档站，以 pnpm workspace、Turborepo、Vite+ 编排构建，并把预编译 Rust archive、SHA-256 与 hosted installer 汇装为公司 FE 系统可接收的 `dist/static + dist/webserver`。

## Background

- 公司系统将本项目登记为 FE 项目，只接受 `dist/static` 与 `dist/webserver` 交付结构。
- 公司构建服务器有 Node 环境而无 Rust；线上 Node 构建不得执行 `cargo`。
- Rust CLI 仍是唯一运行时工具，binary 名仍为 `nlab-node-env-init`；Node workspace 只服务文档、构建编排与静态发布。
- 当前仓库已有 `scripts/package-release.sh`、`release/install.sh.in`、本地 HTTPS server；现有 release staging 尚未接入 FE `dist`。
- 用户已指定 Node `24.15.0`、pnpm `10.12.4`、Turborepo、Vite+、VitePress；当前稳定包版本取 Turbo `2.10.5`、Vite+ `0.2.4`、VitePress `1.6.4`。

## Requirements

### R1. Monorepo 与工具版本

- 保留根 `Cargo.toml`、`src/`、`tests/`，不为目录美观搬迁成熟 Rust crate。
- 新增 pnpm workspace；文档位于 `apps/docs`，Rust release staging 位于 `packages/cli-release`。
- 固定 `.node-version` 为 `24.15.0`、`packageManager` 为 `pnpm@10.12.4`，提交 `pnpm-lock.yaml`。
- Turbo 负责 workspace task/cache；Vite+ 作为统一 Node 命令入口，由 `vp exec` 执行 VitePress CLI。不得把 VitePress `1.6.4` 所需 Vite `^5.4.14` 全局 alias 到 Vite+ core。

### R2. VitePress 文档站

- 以 VitePress 默认主题建立中文静态文档，至少覆盖安装、模式选择、保守流程、激进流程、安全边界、本地开发与发布。
- 首页提供 hosted installer 用法；域名保留部署时注入，不写死公司域名。
- VitePress build 输出须可汇入 `dist/static`，JS/CSS/font/image/media 分目录；不得引入 React 空壳。

### R3. Rust release staging

- Rust 编译仅由开发机或独立 Rust runner 显式执行；默认 Node `build` 不得调用 `cargo`。
- release 命令按平台生成 `nlab-node-env-init-<platform>.tar.gz` 与对应 `.sha256`，版本只从根 `Cargo.toml` 读取。
- staging 支持 `darwin-arm64`、`darwin-x86_64`、`linux-arm64`、`linux-x86_64`；各 target 可由相应 runner 分别填充。
- hosted installer 在 Node 汇装阶段生成，须注入 Cargo 版本、release base URL 与实际可用平台，不能继续硬编码 `2.0.2`。

### R4. FE dist 汇装与 webserver

- `pnpm build` 仅需 Node、预先存在的 release staging，产出：

```text
dist/
├── static/
│   ├── css/
│   ├── js/
│   ├── font/
│   ├── img/
│   ├── media/
│   ├── index.html
│   └── nlab-node-env-init/
│       ├── install.sh
│       └── releases/<version>/...
└── webserver/
```

- `dist/static` 是 web root，故最终 URL 可为 `/nlab-node-env-init/install.sh`，无需暴露 `/static` 前缀。
- `dist/webserver` 提供无第三方运行时依赖的 Node 静态服务入口，支持 VitePress clean URL、正确 MIME、目录穿越防护与静态缓存头。
- 本地 HTTPS 脚本改为服务 `dist/static`，默认配合 `https://localhost:8443/nlab-node-env-init/releases`。

### R5. 校验与清理

- 汇装前校验当前 Cargo 版本目录至少含一个 archive/checksum pair，且 SHA-256 与实际 archive 一致；不完整或损坏时失败。
- Node 单测覆盖 release 发现、installer 渲染、路径安全或等价非平凡逻辑；Rust 单测保持通过。
- 删除误存于 `tests/` 的浏览器导出 HTML 副本；保留 `scripts/manual-e2e/` 源 fixture，不运行 manual E2E。
- 更新 README、AGENTS 与 Trellis backend/frontend spec，使 Node 文档交付与 Rust binary 边界一致。

## Acceptance Criteria

- [x] `corepack pnpm@10.12.4 install --frozen-lockfile` 在 Node `24.15.0` 下成功。
- [x] `pnpm build` 不调用 Cargo，能从 staging 生成规定形态的 `dist`。
- [x] `pnpm test` 与 Node build/校验任务通过。
- [x] 当前宿主平台执行 release packaging 后，archive SHA-256 校验通过，生成 installer 声明的版本与 Cargo 一致。
- [x] `dist/static/index.html`、五类 asset 目录、hosted installer、至少一个 archive/checksum pair、`dist/webserver` 皆存在。
- [x] hosted installer 对 staging 未提供的平台先给出明确错误，不发无意义下载请求。
- [x] `cargo fmt --check`、Clippy、全部 Rust tests、release build、binary help/version 皆通过。
- [x] shell syntax 与 `git diff --check` 通过；manual E2E 未执行。

## Out of Scope

- 公司正式域名、公司专有发布平台配置与其 webserver 启动契约；正式域名以 `NLAB_RELEASE_BASE_URL` 注入。
- 在本机强行交叉编译所有 OS/arch；缺失平台由对应 Rust runner 后续填充。
- Docker/manual destructive E2E。
