# Design：FE monorepo 与 Rust 静态发布

## 1. 结论

保留 Rust crate 于仓库根部。pnpm workspace 只新增两个 Node package：`apps/docs` 与 `packages/cli-release`。三层职责如下：

```text
Rust-capable machine
  cargo build + tar + sha256
      -> packages/cli-release/artifacts/<version>/

Node-only FE build
  Turbo -> vp exec vitepress build
      -> apps/docs/.vitepress/dist/
  node scripts/assemble-dist.mjs
      -> dist/static + dist/webserver
```

Turbo 只负责任务选择与缓存；Vite+ 提供 project Node/command entry；VitePress 仍使用其官方 CLI 与依赖树。此分工避免 Turbo、Vite+ 各自重做同一编译，也避免 Vite+ core alias 破坏 VitePress 1.x 的 Vite 约束。

## 2. 目录

```text
apps/docs/
├── package.json
├── .vitepress/config.mts
├── .vitepress/theme/
└── docs/**/*.md

packages/cli-release/
├── package.json
├── README.md
└── artifacts/<cargo-version>/*.{tar.gz,sha256}

scripts/
├── package-release.sh
├── assemble-dist.mjs
├── assemble-dist.test.mjs
├── verify-dist.mjs
└── serve-release.*

webserver/server.mjs
```

根 `package.json` 固定运行时/包管理器和统一命令；`pnpm-workspace.yaml` 只收 `apps/*`、`packages/*`。

## 3. Node task 契约

- `pnpm dev`：Turbo 启动 docs dev task。
- `pnpm build:docs`：Turbo 只构建 VitePress，输出 workspace 内部临时结果。
- `pnpm build`：先构建 docs，再由固定 Node 24 执行 stdlib assembler；全程不执行 Cargo。
- `pnpm release:cli`：显式进入 `@nlab/cli-release` package，调用 shell release 脚本；仅 Rust-capable 环境执行。
- `pnpm test`：Node unit tests；不启动真实服务、不下载 binary。
- `pnpm check`：测试、文档构建、dist shape 与 release checksum 校验。

Turbo `build` output 为 `apps/docs/.vitepress/dist/**`；`dev` 禁用缓存且为 persistent。最终根 `dist` 由单一 assembler 所有，避免多个 workspace 并发写同目录。

## 4. 文档构建

VitePress root 为 `apps/docs/docs`。配置 `cleanUrls`、本地搜索、中文导航；Rollup output 将入口/chunk 放入 `js/`，CSS/font/image/other asset 分别落入 `css/`、`font/`、`img/`、`media/`。assembler 将所有 HTML 与上述目录复制至 `dist/static`，并补齐空目录。

文档内容不复制两份流程源文档全文；面向使用者重述行为，并链接仓库维护文档。这样需求源仍由 `docs/保守重构方案.md`、`docs/激进模式流程重构梳理.md` 所有。

## 5. Release contract

`package-release.sh`：

1. 从 `Cargo.toml` 取 version。
2. 未显式给 platform 时按宿主选 label，并使用 native release build；显式 platform 时映射 Rust target。
3. 产出 tar.gz 与 SHA-256 至 `packages/cli-release/artifacts/<version>`。
4. 不生成 hosted installer，不读取域名。

`assemble-dist.mjs`：

1. 解析 Cargo version。
2. 发现当前版本所有合法 platform pair，拒绝孤立、未知名或 checksum mismatch。
3. 至少需一个 pair；实际平台清单写入 installer。
4. 以 `NLAB_RELEASE_BASE_URL` 渲染模板；未设置时仅本地构建默认 `https://localhost:8443/nlab-node-env-init/releases`。
5. 原子思路为先清理并重建整个 ignored `dist`；源码与 staging 不修改。

缺失平台不伪造 archive。installer 在下载前检查 embedded available-platform list，给出明确错误。正式四平台完整性由发布 runner 聚合门禁负责，不由无 Rust 的 FE build 猜测。

## 6. Static server

`dist/webserver/server.mjs` 仅使用 Node stdlib。将 `../static` 作为 immutable web root；URL 解码后 normalize 并校验仍在 root；依次尝试 exact file、`.html`、`index.html`。HTML 不长期缓存，带 hash 的 JS/CSS/font/image 可 immutable cache。

公司若有专有 webserver，可替换 `webserver/` source，而不改 docs 或 release contract。

## 7. Rollback 与兼容

- Rust CLI source/layout/behavior不变；Node 交付可由删除新增 workspace 文件整体回退。
- `release-site/` 被新 staging/dist 取代；旧 localhost URL 保持 `/nlab-node-env-init/install.sh`。
- 根 `install.sh` 继续支持源码旁 native Cargo 安装；hosted installer 只来自 template rendering。
- `dist`、VitePress cache 与 Turbo cache 均 ignored；release artifacts 明确可入 Git，供无 Rust 构建服务器消费。

## 8. 测试

- Node unit tests 使用 `node:test` 与 TempDir，覆盖 Cargo version parse、artifact pair/checksum、installer placeholders/platform list、safe web path。
- `pnpm build` 是跨层集成门禁；检查 HTML asset reference 与最终目录。
- Rust 原门禁全跑；manual E2E 不跑。
