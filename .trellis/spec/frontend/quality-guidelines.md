# Frontend Quality

production 仍运行 Rust 质量门禁，见 `../backend/quality-guidelines.md`。

手工 E2E 静态报告页须：

- 无外链资源、网络请求或 build step；`file://` 直接可开。
- mobile 可读、keyboard focus 可见、支持 reduced motion。
- 粘贴内容只入 localStorage；不得执行或解释为 HTML，不打印 proxy/token 等通用环境。
- 提供纯只读 post-state collector 与 Markdown 导出；case oracle 与真实 fixture 常量同步。
