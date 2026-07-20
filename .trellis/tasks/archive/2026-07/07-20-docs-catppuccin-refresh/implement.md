# Implementation Plan

## 1. 文案

- [x] 删除 install 页 CDN 重复段。
- [x] 按页面职责精简十份 Markdown，保留命令、矩阵、安全与失败契约。
- [x] 搜索重复短语、旧 CDN installer 文案与断链。

## 2. 主题

- [x] exact 加入 `@catppuccin/vitepress@0.1.2` 并更新 lockfile。
- [x] 载入 Macchiato/Mauve，配置 Latte/Macchiato Shiki。
- [x] 重写薄层 CSS：token、hero、cards、nav/sidebar、doc、code/table、search、focus、responsive、reduced-motion。
- [x] 不改 CDN plugin、base、logo 路径与 dist assembler。

## 3. 验证

- [x] `rg` 验证 CDN 文案已删。
- [x] `git diff --check`。
- [x] `corepack pnpm@10.12.4 test`。
- [x] `corepack pnpm@10.12.4 check`。
- [x] 本地 preview 截取首页/正文 desktop/mobile 与 light/dark，检查 console、overflow、focus。
- [x] `node packages/docs/scripts/verify-dist.mjs`。

## 4. 完成

- [x] 用 `trellis-check` 做全量审查。
- [x] 评估 frontend spec 是否需记录 Catppuccin 主题事实。
- [x] 提交 task 相关改动，归档 Trellis task。
