# 精简文档并升级 Catppuccin 主题

## Goal

压缩 VitePress 全站文案，去重复而不损契约；采用 Catppuccin 官方主题，提升明暗模式、首页、导航、正文与移动端观感。

## Background

- 用户点名删除 `packages/docs/docs/guide/install.md` 中“CDN 中另有同字节副本”及其命令块。
- `packages/docs/docs/**/*.md` 共十份用户与维护文档，存在首页、why、install、configuration 间的重复解释。
- 现主题仅覆少量蓝绿 CSS 变量，仍近 VitePress 默认外观。
- Catppuccin 官方提供 `@catppuccin/vitepress`；其 0.1.2 基于 VitePress `^1.2.3`，兼容仓库 1.6.4，并保留默认主题接口。

## Requirements

### R1. 删除 CDN 重复安装段

- 删除“CDN 中另有同字节副本：”及紧随的 CDN `curl` 命令。
- 保留发布实现中的 `dist/static/install.sh`，仅删用户文案，不改发布契约。

### R2. 全站文案收敛

- 审计并精简 `packages/docs/docs/**/*.md` 全部十份 Markdown。
- 用 Caveman full 风格：短句、主动语态、少铺陈；技术名、命令、版本、错误边界与安全约束保持准确。
- 首页只给定位与最短路径；why 只讲问题模型；install 只讲操作；configuration 只讲项目契约；mode 页只讲各自行为；maintainer 页只讲开发与发布。
- 不删除执行所需命令、版本矩阵、平台范围、清理/回滚警示及服务端 frozen install 契约。

### R3. Catppuccin 主题与 UI

- 使用官方 `@catppuccin/vitepress` exact 版本，Latte 为 light、Macchiato 为 dark、Mauve 为 accent。
- Shiki 同步使用 `catppuccin-latte` / `catppuccin-macchiato`。
- 延伸默认主题，不另造 layout；定制首页 hero、feature card、nav/sidebar、按钮、代码块、表格、搜索与 focus state。
- 保持现有 `/node_cli_initializer/` base、CDN asset rewrite、`terminal.svg` 路径、导航路由、搜索及 dist 结构。
- mobile 可读、键盘 focus 清晰、`prefers-reduced-motion` 下停用非必要动效。

## Acceptance Criteria

- [x] `rg "CDN 中另有同字节副本|s1\\.zhuanstatic\\.com/u/node_cli_initializer/static/install\\.sh" packages/docs/docs` 无匹配。
- [x] 十份 Markdown 均经精简；内容职责不再大段互抄，所有命令、矩阵、安全边界仍可查。
- [x] `packages/docs/package.json` exact pin `@catppuccin/vitepress@0.1.2`，lockfile 同步。
- [x] 主题入口载入官方 Macchiato/Mauve CSS，config 使用 Catppuccin Shiki 明暗主题。
- [x] 首页与至少一份正文页经 desktop/mobile、light/dark 视觉核验；无溢出，focus 可见，reduced-motion 生效。
- [x] `corepack pnpm@10.12.4 test`、`corepack pnpm@10.12.4 check` 通过；`verify-dist` 继续证明发布结构与 CDN URL 契约。

## Out of Scope

- 不改 Rust CLI、installer、release archive 或 dist assembler 行为。
- 不引入自定义 Vue layout、组件库、外链字体或运行时主题脚本。
- 不删除 `dist/static/install.sh`。
