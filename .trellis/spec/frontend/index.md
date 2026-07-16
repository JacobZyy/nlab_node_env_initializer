# Frontend: VitePress Documentation and FE Distribution

本仓库以 VitePress 生成 production 静态文档，并将预编译 Rust release 汇装为公司 FE `dist`。CLI 运行时实现规范仍见 `../backend/`。

## Stack

- Node 24.15.0、pnpm 10.12.4。
- Turbo 2.10.5 调度 workspace task；Vite+ 0.2.4 以 `vp exec` 启动 VitePress 1.6.4。
- `packages/docs` 是 production docs；`packages/cli/scripts/manual-e2e/test-report.html` 仍是独立、无 build 的本机表单。
- 根 `vite.config.ts` 定义 Vite+ `release` 与 `precommit-cli` 任务。
- `pnpm build` 只能消费 `packages/cli/artifacts`，不得调用 Cargo。

## 规范

- [目录与构建边界](./directory-structure.md)
- [Release 与 pre-commit 契约](./release-pipeline.md)
- [质量门禁](./quality-guidelines.md)
