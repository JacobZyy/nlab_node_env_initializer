# Frontend: Production N/A

本仓库无 production browser UI、frontend framework 或 TypeScript source。所有运行时实现规范见 `../backend/`。

唯一例外为 `scripts/manual-e2e/test-report.html`：本机手工 E2E 的静态回传表单，不参与 binary/release 交付，不得引入 npm/build/runtime dependency 或网络请求。
