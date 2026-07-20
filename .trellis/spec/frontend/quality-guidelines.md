# Frontend Quality

## Required gates

```bash
corepack pnpm@10.12.4 install --frozen-lockfile
corepack pnpm@10.12.4 test
corepack pnpm@10.12.4 check
```

- Node/pnpm/Turbo/Vite+/VitePress version 必须 exact pin；提交 `pnpm-lock.yaml`。
- VitePress link/build error 为失败；最终需 `dist/webserver/{index.html,404.html,guide,maintainer,hashmap.json,install.sh}`、`dist/static/{css,js,font,img,media,install.sh}` 与根 `release/<version>` 至少一组有效 pair；dist 根 index/asset mirror/installer、static 内 HTML 与 `dist/nlab-node-env-init` 必须不存在。
- VitePress `base` 必须为 `/node_cli_initializer/`；build 生成的 JS/CSS/font/image/media 与 page chunk 引用须以 `https://s1.zhuanstatic.com/u/node_cli_initializer/static/` 开头；webserver public `terminal.svg` 须以 `/node_cli_initializer/img/terminal.svg` 引用；static/webserver 两份 installer 必须字节相同。
- 主题改动须 build 后目测首页与正文之 desktop/mobile、light/dark；断言 document 无横向溢出、console 无 error/warning、keyboard focus 可见、`prefers-reduced-motion` 有兜底。
- assembler 必须验证根 `release` 的 SHA-256、Cargo version、installer placeholder/platform；Node build 不得调用 Cargo，亦不得复制 archive 到 `dist`。
- pre-commit 必须只打包当前平台，并精确 `git add` 本次 archive/checksum；不得 `git add -A`。
- Node 非平凡 parser/path guard 使用 `node:test` 与 TempDir；测试不得下载 release 或启动真实服务。
- Python local HTTPS path mapping 使用 stdlib `unittest` 与 `TemporaryDirectory`；不得真实绑定端口。

production 仍运行 Rust 质量门禁，见 `../backend/quality-guidelines.md`。

手工 E2E 静态报告页须：

- 无外链资源、网络请求或 build step；`file://` 直接可开。
- mobile 可读、keyboard focus 可见、支持 reduced motion。
- 粘贴内容只入 localStorage；不得执行或解释为 HTML，不打印 proxy/token 等通用环境。
- 提供纯只读 post-state collector 与 Markdown 导出；case oracle 与真实 fixture 常量同步。
