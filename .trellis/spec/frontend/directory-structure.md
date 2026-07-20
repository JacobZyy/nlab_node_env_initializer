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
└── scripts/manual-e2e/      # destructive manual fixtures/report

release/<Cargo version>/*.{tar.gz,sha256}
vite.config.ts               # root Vite+ release/precommit task graph
.vite-hooks/pre-commit       # tracked hook entry
```

- `packages/cli` 与 `packages/docs` 是唯一业务 packages；不得恢复 `apps/docs` 或独立 `packages/cli-release`。
- `packages/docs` 只写文档与 release tooling；不得读取 Cargo `target` 或解包 release binary。
- 根 `release` 只存预编译制品，不得提供 npm/npx launcher，亦不得定义 Node `build` 触发 Cargo。
- `dist` 只由 `packages/docs/scripts/assemble-dist.mjs` 整体重建；根 `vite.config.ts` 负责调用，workspace 不得并发写 `dist`。
- `dist/webserver` 是页面根：存 `index.html`、`404.html`、`guide/`、`maintainer/`、`hashmap.json`、`img/terminal.svg` 与一份 hosted installer；route HTML 用于直访、刷新与预渲染首屏。本仓库不提供自定义 production server。
- `dist/static` 存 build 生成的 JS/CSS/font/image/media canonical 集与同字节 hosted installer；不得放 HTML 或文档路由。
- assembler 将 `dist/static/{css,js,font,img,media}` 镜像到 `dist` 根同名目录，并写 `dist/install.sh`；公司测试/CDN 以 `dist` 为根，故公开 URL 不带 `/static`。根仍不得存页面或 release archive。
- VitePress 1.6 以顶层 `assetsDir: "static/js"` 定位 client chunks，只定制 Rollup `assetFileNames` 分流至 `static/css|font|img|media`；不得全局覆盖 `entryFileNames`/`chunkFileNames`，否则 SSR 仍寻找 `.vitepress/.temp/app.js` 而失败。
- Vite `experimental.renderBuiltUrl` 将 build asset 索引至 `https://s1.zhuanstatic.com/u/node_cli_initializer/**`；VitePress 固定生成的 `vp-icons.css` 由 `transformHtml` 对齐同一 CDN，assembler 再移入 `dist/static/css` 并镜像到 `dist/css`。
- VitePress 1.6 的 `pathToFile` 会把页面动态 chunk 拼成 `site base + assetsDir`，不经过 `renderBuiltUrl`。锁定版本的 pre-transform 必须只把该 page-chunk expression 改为 CDN `/js`；若上游源码签名漂移，build 直接失败，禁止静默回落到 `/node_cli_initializer/static/js`。
- VitePress `base` 固定为 `/node_cli_initializer/`；webserver public asset `img/terminal.svg` 由 VitePress 加 base 后以 `/node_cli_initializer/img/terminal.svg` 引用，不走 CDN。
- Vite+ local project mode 用 `vp exec` 执行 VitePress 等 `node_modules/.bin`；assembler/verification 等 Node stdlib script 直接用锁定的 `node`，不使用不存在的 local `vp node`。

测试专用静态页面仅置于 `packages/cli/scripts/manual-e2e`，与对应 setup/collector 同目录；不得置入 CLI source、release archive、VitePress site 或 installer。
