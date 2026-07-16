# Frontend Directory Structure

```text
apps/docs/
├── package.json
└── docs/
    ├── .vitepress/config.mjs
    ├── .vitepress/theme/
    ├── guide/
    └── maintainer/

packages/cli-release/
├── package.json
└── artifacts/<Cargo version>/*.{tar.gz,sha256}

scripts/release-lib.mjs      # release decoder/checksum/dist owner
scripts/assemble-dist.mjs    # generated dist entry
scripts/verify-dist.mjs      # final shape gate
webserver/server.mjs         # dependency-free static server
```

- 根 Cargo crate 不迁入 Node workspace；Rust source layout见 `../backend/directory-structure.md`。
- `apps/docs` 只写文档与主题；不得读取 Cargo target 或 release binary。
- `packages/cli-release` 只存预编译制品，不得提供 npm/npx launcher，亦不得定义默认 `build` 触发 Cargo。
- `dist` 只由根 assembler 整体重建；workspace 不得并发写 `dist`。
- `dist/static` 是 web root；installer 固定发布于 `/nlab-node-env-init/install.sh`。
- VitePress 1.6 以顶层 `assetsDir: "js"` 定位 client chunks，只定制 Rollup `assetFileNames` 分流 CSS/font/image；不得全局覆盖 `entryFileNames`/`chunkFileNames`，否则 SSR 仍寻找 `.vitepress/.temp/app.js` 而失败。
- Vite+ local project mode 用 `vp exec` 执行 VitePress 等 `node_modules/.bin`；assembler/verification 等 Node stdlib script 直接用锁定的 `node`，不使用不存在的 local `vp node`。

测试专用静态页面仅置于 `scripts/manual-e2e/`，与对应 setup/collector 同目录；不得置入 `src/`、release archive 或 installer。
