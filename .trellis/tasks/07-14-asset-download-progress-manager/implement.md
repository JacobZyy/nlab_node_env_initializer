# 并行资产下载与进度展示：实施计划

## 0. 并发协作门禁

- [ ] 运行 `git status --short`、`task.py current --source` 和 `task.py list`，确认本 task 状态及另一个 task 的最新文件。
- [ ] 明确排除 `.trellis/tasks/07-14-curl-bootstrap-standalone-entry/`，不读取后改写、不 stage、不 commit。
- [ ] 将已观测的并发改动 `src/lib/managers/proto.ts`、`src/lib/plans/aggressive-runtime.ts`、`test/aggressive-runtime.test.ts`、`test/proto-manager.test.ts` 视为外部已有工作；尤其先理解 `aggressive-runtime.ts` 的新契约，再接入 async prefetch。
- [ ] 重新读取并发 task 已修改的 backend `network-transaction`、`error-handling`、`quality` specs，以其落地版本作为本 task 的规范基线。
- [ ] 重新检查 `src/lib/network/prefetch.ts`、`src/lib/run.ts`、`package.json`、`pnpm-lock.yaml` 是否已被并发 task 修改；如有重叠，先合并其当前契约再实现本设计。
- [ ] 后续只 stage 本 task 明确列出的文件，禁止 `git add .`。

## 1. 建立下载事件与异步执行契约

- [ ] 定义 `DownloadProgressEvent`、manager options/result、可注入 `DownloadRunner`。
- [ ] 保证事件 owner 唯一，renderer/tests 直接导入 typed contract。
- [ ] 明确 timeout、AbortSignal、错误脱敏和 renderer cleanup 行为。
- [ ] 保持通用 `run()` 的同步行为，不做无关全局重构。

Review gate:

- [ ] 类型层没有 `any`、字符串异常或包含 env/credential URL 的事件字段。
- [ ] async 边界只扩散到 `prefetchCurlAssets` 及其两个 runtime callers。

## 2. 实现 `download-manager.ts`

- [ ] 构造稳定 job 列表与本次运行唯一的 partial/header 路径。
- [ ] 实现默认 concurrency `2` 的 bounded worker pool。
- [ ] 使用 async `spawn()` 执行 silent curl，捕获 stderr，不继承 stdio。
- [ ] 实现 partial size/header sampling、rolling speed、可选 total bytes。
- [ ] 实现 exit、timeout、abort、空文件和 integrity mismatch 分类。
- [ ] 成功校验后 atomic rename；失败路径统一清理 timer/child/temp files。
- [ ] 所有 jobs all-settled，并按输入资产顺序生成 entries/failures。

Review gate:

- [ ] 单元测试证明活动 downloader 永不超过 `2`。
- [ ] 乱序完成不改变最终结果顺序。
- [ ] 任一 job 抛错不会遗留 worker、timer 或 renderer。

## 3. 实现 `download-progress.ts`

- [ ] 添加 `cli-progress` 到 `devDependencies`，同步更新 lockfile。
- [ ] 实现事件 reducer，集中计算 aggregate/active/final state。
- [ ] 实现 TTY MultiBar：aggregate、known-size bar、unknown-size activity、speed/ETA、窄终端标签。
- [ ] 实现非 TTY 生命周期行；禁止 sampling tick 输出。
- [ ] 实现 idempotent `stop()` 与异常/取消 `finally` cleanup。
- [ ] 对所有用户可见错误做 URL query/proxy credential 脱敏。

Review gate:

- [ ] TTY renderer 测试使用注入 stream/TTY capability，不依赖真实终端。
- [ ] 非 TTY snapshot 无 ANSI cursor control、curl table 或高频进度行。

## 4. 接入资产预取与两种 runtime

- [ ] 将 `prefetchCurlAssets()` 改为 async，并在 cache hit/miss 路径正确发送事件。
- [ ] 由 manager 处理单资产 fixed integrity；保留 `verifyNodeArchivePair()` 和 network state 分类。
- [ ] aggressive/conservative runtime 显式 `await prefetchCurlAssets()`。
- [ ] 仅 curl assets 进入下载池；`stagePackageAssets()`、proto/Bun/Corepack consumer 保持现有串行顺序。
- [ ] renderer 在 app/runtime 组合边界创建并在 `finally` 停止，避免与 prompt 输出交错。
- [ ] 保持 valid entries 的 manifest 写入和 required failure gate 行为。

Review gate:

- [ ] aggressive 模拟多 Node assets 时能看到并行下载事件。
- [ ] conservative cache hit 和单资产下载不退化。
- [ ] failed required asset 后 backup/mutation callbacks 未执行。

## 5. 测试

- [ ] 新增 `test/download-manager.test.ts`：并发上限、cache-independent jobs、乱序、timeout、abort、空文件、checksum mismatch、cleanup、failure aggregation。
- [ ] 新增 `test/download-progress.test.ts`：TTY known/unknown、aggregate、cached、failed、stop、non-TTY deterministic lines、脱敏。
- [ ] 更新 `test/prefetch.test.ts` 为 async，覆盖 cache hit、Node pair、state classification 和 manager integration。
- [ ] 更新 aggressive/conservative runtime tests，证明 gate 顺序与 consumer 串行未变。
- [ ] 必要时扩展 Docker fake curl，使其覆盖 silent args 和 CLI 输出不含 curl 默认表头。
- [ ] 测试只使用 fake runner、temporary directory/HOME，不访问真实网络。

## 6. Bundle 与全量验证

- [ ] `pnpm typecheck`
- [ ] `pnpm lint:fix`
- [ ] `pnpm test:run`
- [ ] `pnpm build`
- [ ] `git diff --check`
- [ ] `node dist/index.mjs --help`
- [ ] `node dist/index.mjs --version`
- [ ] `./test/docker-e2e.sh`
- [ ] 检查 tarball/bundle，确认 `cli-progress` 已内联、`dependencies` 为空、只有单入口 bundle。
- [ ] 检查 CLI 输出：无 `% Total` 表格；TTY/non-TTY 分支符合 PRD。

## 7. 完成前复核

- [ ] 再次检查并发 task 是否改动相同源码或 lockfile；保留双方变更并运行完整门禁。
- [ ] 按 Trellis 要求判断是否需要更新 backend network/logging/quality spec。
- [ ] 对照 `prd.md` 逐条勾选 acceptance criteria。
- [ ] 未获明确授权时，不执行版本更新、commit、push 或 publish。

## Risky Files and Rollback Points

| Area | Risk | Rollback point |
|---|---|---|
| `prefetch.ts` async conversion | caller 漏 `await`、gate 提前继续 | 保留原 `PrefetchResult`，先跑 focused runtime tests |
| child lifecycle | timeout/abort 后孤儿 curl | manager tests 必须断言 kill/cleanup/finally |
| progress renderer | TTY 状态未恢复、日志互相覆盖 | renderer 可完全禁用并回退 non-TTY lifecycle logger |
| package/lockfile | 与 curl-bootstrap task 冲突 | 重新读取对方落地版本，手工合并，禁止覆盖整个文件 |
| cache temp naming | partial 冲突或未验证 rename | unique per-run paths；final rename 只发生在 integrity pass 后 |

本设计不改变 cache manifest schema，必要时可回退 manager/renderer 接入而无需迁移用户缓存。
