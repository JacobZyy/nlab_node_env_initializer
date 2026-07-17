# Frontend Directory Structure

```text
packages/docs/
├── package.json
├── docs/
│   ├── .vitepress/config.mjs
│   ├── .vitepress/theme/
│   ├── guide/
│   └── maintainer/
├── release/install.sh.in
└── scripts/
    ├── release-lib.mjs      # artifact decode/checksum/dist owner
    ├── assemble-dist.mjs    # generated dist entry
    ├── verify-dist.mjs      # final shape gate
    └── serve-release.*      # local HTTPS only

packages/cli/
├── artifacts/<Cargo version>/*.{tar.gz,sha256}
└── scripts/manual-e2e/      # destructive manual fixtures/report

vite.config.ts               # root Vite+ release/precommit task graph
.vite-hooks/pre-commit       # tracked hook entry
```

- `packages/cli` 与 `packages/docs` 是唯一业务 packages；不得恢复 `apps/docs` 或独立 `packages/cli-release`。
- `packages/docs` 只写文档与 release tooling；不得读取 Cargo `target` 或 release binary。
- `packages/cli/artifacts` 只存预编译制品，不得提供 npm/npx launcher，亦不得定义 Node `build` 触发 Cargo。
- `dist` 只由 `packages/docs/scripts/assemble-dist.mjs` 整体重建；根 `vite.config.ts` 负责调用，workspace 不得并发写 `dist`。
- `dist` 是 web root：`index.html`、`404.html`、文档路由、`hashmap.json` 与 `nlab-node-env-init/**` 皆位于根下；installer 固定发布于 `/nlab-node-env-init/install.sh`。
- `dist/static` 只存 JS/CSS/font/image/media；不得放 `index.html`、文档路由或 installer。
- `dist/webserver` 仅作为公司 FE 产物结构的保留目录；本仓库不得恢复自定义 `server.mjs`。
- VitePress 1.6 以顶层 `assetsDir: "static/js"` 定位 client chunks，只定制 Rollup `assetFileNames` 分流至 `static/css|font|img|media`；不得全局覆盖 `entryFileNames`/`chunkFileNames`，否则 SSR 仍寻找 `.vitepress/.temp/app.js` 而失败。
- VitePress 固定在输出根生成 `vp-icons.css`；配置须将 HTML 引用改为 `/static/css/vp-icons.css`，assembler 再把该文件移入 `dist/static/css`。
- Vite+ local project mode 用 `vp exec` 执行 VitePress 等 `node_modules/.bin`；assembler/verification 等 Node stdlib script 直接用锁定的 `node`，不使用不存在的 local `vp node`。

测试专用静态页面仅置于 `packages/cli/scripts/manual-e2e`，与对应 setup/collector 同目录；不得置入 CLI source、release archive、VitePress site 或 installer。
