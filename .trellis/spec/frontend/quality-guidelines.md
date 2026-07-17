# Frontend Quality

## Required gates

```bash
corepack pnpm@10.12.4 install --frozen-lockfile
corepack pnpm@10.12.4 test
corepack pnpm@10.12.4 check
```

- Node/pnpm/Turbo/Vite+/VitePress version 必须 exact pin；提交 `pnpm-lock.yaml`。
- VitePress link/build error 为失败；最终需根 `dist/index.html`、`dist/static/{css,js,font,img,media}`、根 `dist/nlab-node-env-init/install.sh`、至少一组有效 release pair 与 `dist/webserver/` 目录；`dist/static/index.html` 必须不存在。
- 所有生成 HTML 的 JS/CSS/font/image/media 引用必须带 `/static/` 前缀；根级 `hashmap.json` 属路由元数据，可保留于 web root。
- assembler 必须验证 SHA-256、Cargo version、installer placeholder/platform；Node build 不得调用 Cargo。
- pre-commit 必须只打包当前平台，并精确 `git add` 本次 archive/checksum；不得 `git add -A`。
- Node 非平凡 parser/path guard 使用 `node:test` 与 TempDir；测试不得下载 release 或启动真实服务。

production 仍运行 Rust 质量门禁，见 `../backend/quality-guidelines.md`。

手工 E2E 静态报告页须：

- 无外链资源、网络请求或 build step；`file://` 直接可开。
- mobile 可读、keyboard focus 可见、支持 reduced motion。
- 粘贴内容只入 localStorage；不得执行或解释为 HTML，不打印 proxy/token 等通用环境。
- 提供纯只读 post-state collector 与 Markdown 导出；case oracle 与真实 fixture 常量同步。
