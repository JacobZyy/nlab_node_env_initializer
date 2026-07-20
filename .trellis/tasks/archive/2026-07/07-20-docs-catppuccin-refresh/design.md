# Design：精简文案与 Catppuccin 主题

## 1. 方案

保留 VitePress 默认主题之路由、搜索、sidebar 与可访问性；仅引入 Catppuccin 官方 CSS，再以仓库 `style.css` 做产品化薄层。此法较替换第三方 layout 少依赖、少迁移风险，亦不触碰现有 CDN 构建插件。

## 2. 文案边界

```text
index       定位 + 两条命令 + 模式入口
why         四类漂移 + 机器/项目两层契约
install     安装、初始化、zz、提交、本地安装
config      文件目标 + pnpm approval + 失败边界
modes       选择与两次授权
conservative/aggressive/safety 运行态细则
maintainer  开发与发布命令
```

逐页删重复解释；以链接代复述。代码块、版本表、退出/回滚语义为不可压缩事实。

## 3. 视觉方向

主题名：**Pastel Terminal**。

- Light：Catppuccin Latte；Dark：Macchiato。
- Accent：Mauve；辅助色取 Teal、Green。
- 字体：沿用 VitePress 本地 Inter 与系统中文字体，代码沿用 mono；不添网络字体。
- 布局：文档仍为标准三栏；首页 hero 呈终端工作台，features 如三张状态卡。
- 标志：`terminal.svg` 与细网格/提示符语汇；仅 link card 响应 hover，reduced-motion 禁用非必要动效。

## 4. 文件与依赖

- `packages/docs/package.json`、`pnpm-lock.yaml`：加入 exact `@catppuccin/vitepress@0.1.2`。
- `.vitepress/theme/index.js`：先载官方 Macchiato/Mauve CSS，再载本地 override。
- `.vitepress/theme/style.css`：只写视觉覆层；尽量用 Catppuccin/VitePress variables。
- `.vitepress/config.mjs`：Shiki 明暗主题、theme-color；不改 asset/CDN 函数。
- `docs/**/*.md`：全站精简。

## 5. 风险与回退

- 官方包只含 CSS，沿用 DefaultTheme；VitePress 1.6.4 契约不变。
- CSS selector 限于公开 VitePress class；不 alias 内部组件。
- 若官方 CSS 与本地 override 冲突，后载本地 CSS，以少量 variables 收口。
- 回退仅需移除 package/import/markdown theme，并恢复 style；无数据迁移。
