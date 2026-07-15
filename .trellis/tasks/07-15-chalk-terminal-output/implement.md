# Implement Plan: Chalk 终端输出与 Vite+ 子阶段进度

## 1. Dependency and Theme

- [x] 使用 pnpm 将 `chalk` 加入 `devDependencies`，移除 `picocolors`。
- [x] 新建 `src/lib/terminal-theme.ts`，实现语义 theme factory、stdout/stderr 默认实例。
- [x] 新增强制有色/无色 theme 单测。

## 2. Formatter Migration

- [x] `src/lib/output.ts` 接入 heading/accent/status/path/value 样式，增加 step progress formatter。
- [x] 环境 snapshot 通过纯 formatter 输出，保持现有信息和顺序。
- [x] `src/lib/network/report.ts` 按 ready/degraded/blocked 和 target result 着色。
- [x] 替换 run/install/confirm/failure/download progress 的 `picocolors` 调用。
- [x] 保持无色模式现有语义断言。

## 3. Vite+ Progress

- [x] `ExecutionContext` 增加可选 `onStepProgress`。
- [x] Vite+ manager 接受可选 progress callback，覆盖 installer 和 default setup 子阶段。
- [x] aggressive runtime 将 callback 绑定到对应 step id，并补 nrm source 阶段。
- [x] app 在活跃 installer spinner 上调用 `message()`；其他场景输出确定性进度行。
- [x] 测试子阶段集合、顺序、无 reporter 兼容性。

## 4. Validation

- [x] 运行受影响 Vitest 文件：7 files / 47 tests passed。
- [x] 运行 `pnpm typecheck`：passed。
- [x] 运行任务文件定向 ESLint：passed；全仓 `lint:fix` 的既有问题见下方记录。
- [x] 运行 `pnpm test:run`：294/295 passed；未改动的 `test/local-reset.test.ts` 仍有 1 个既有 fixture 断言失败，按用户要求跳过。
- [x] 运行 `pnpm build`：passed。
- [x] 运行 `git diff --check`、`node dist/index.mjs --help`、`node dist/index.mjs --version`：passed。
- [x] 确认 `package.json` 的 `dependencies` 为空/缺失，bundle 无外部 Chalk/picocolors runtime import。
- [x] 不运行 `./test/docker-e2e.sh` 或其他 E2E；记录为用户手动验证项。

## 5. Finish

- [x] 对照 PRD AC 逐项审查。
- [x] 更新 logging spec，记录语义主题和 Vite+ 子阶段 progress contract。
- [x] 最终交付列出原输出、优化点、未运行 E2E、手动测试建议。

## Validation Notes

- 全仓 `pnpm lint` 仍报 13 个既有 error：`scripts/manual-e2e/README.md` 格式、`src/lib/migration/dedupe.ts` 正则、`src/lib/migration/inventory.ts` 复杂度、`test/docker-e2e-script.test.ts` 引号、`test/local-reset.test.ts` 模板字符串；这些文件未纳入本任务改动。
- `pnpm-lock.yaml` 中仍有开发工具传递依赖的 `picocolors`，`pnpm why picocolors` 已确认不存在根 importer 直接依赖。
- Docker E2E 与真实激进模式安装未运行，留给用户手测。

## Risky Files and Rollback Points

- `src/types.ts`：`onStepProgress` 必须保持可选，不能改变旧 runtime。
- `src/app.ts`：spinner 只在已经 active 时更新，失败/完成必须只 stop 一次。
- `src/lib/managers/vite-plus.ts`：progress callback 不能改变命令、env、stream、timeout 或错误判定。
- `package.json` / `pnpm-lock.yaml`：只迁移颜色依赖，不更新无关包。
