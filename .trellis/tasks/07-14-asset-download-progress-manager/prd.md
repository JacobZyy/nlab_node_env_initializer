# 并行资产下载与进度展示

## Goal

将共享的 curl 资产预取路径改造成独立、可测试的下载子系统：以固定上限并行下载资产，向 CLI 输出可读的总体/单资产进度，替代当前原始 curl 进度表，同时完整保留缓存、校验和资产门禁语义。

激进方案是主要收益场景；保守方案复用同一 `prefetchCurlAssets` 路径，因此同步获得相同行为。

## Confirmed Facts

- `src/lib/network/prefetch.ts` 当前使用 `for...of` 串行处理 curl 资产，并通过 `stream: true` 直接透传 curl 输出。
- `src/lib/run.ts` 基于 `spawnSync()`；同步子进程会阻塞事件循环，不能支撑实时自定义进度或并发任务。
- 激进方案会产生多组 Node checksum/archive 资产以及 proto binary 资产；下载目标互相独立，适合有界并行。
- npm/Corepack/Bun/proto consumer staging 和 proto toolchain 安装会操作共享目录或状态，不属于本次并行下载范围。
- 所有 required assets 必须在 backup/mutation 前完成下载和完整性校验；partial 文件不得成为缓存条目。
- 发布产物必须保持单一 `dist/index.mjs`，新增运行时库放入 `devDependencies` 并由 tsdown bundle。

## Requirements

1. 新增独立下载管理模块，统一负责 curl job、异步子进程、并发队列、timeout、临时文件、完整性校验和原子落盘。
2. curl 资产默认并发上限为 `2`；按资产输入顺序调度，但完成顺序允许不同。暂不新增用户可见 flag。
3. curl 使用 `--silent --show-error`，禁止继续透传默认进度表；保留 `--fail`、redirect、retry 和断点续传语义。
4. 下载管理模块输出单一、带类型的进度事件协议；渲染器不得重新解析 curl 人类可读输出。
5. TTY 输出显示总体完成数与最多两个活动资产；已知总大小时显示百分比、字节数、速度和 ETA，未知大小时显示已下载字节、速度和活动状态。
6. 非 TTY/CI 输出稳定的 start/completed/cached/failed 行，不使用光标回写，不按采样周期刷屏。
7. 使用 `cli-progress.MultiBar` 作为 TTY 渲染方案；依赖放入 `devDependencies`，并验证被打入单 bundle。
8. 进度展示不得泄漏 proxy credentials、URL query、token 或完整 child environment；失败信息只保留可操作的资产/阶段上下文和脱敏错误。
9. verified cache hit 不启动 curl，并计入总体 cached/completed；下载成功后仍执行现有固定 digest 与 Node SHASUMS pair 校验。
10. 每个下载 job 使用本次运行唯一的 partial/header 文件；失败、timeout 或取消时清理本 job 临时文件，不污染其他并发 job。
11. 所有 job 均收敛后统一返回成功项和失败 asset IDs；任一 required asset 失败时资产门禁保持 `blocked`，不得进入 backup/mutation。
12. npm/Corepack/Bun/proto consumer staging、proto toolchain 安装及后续 transaction step 保持串行和现有行为。
13. 不新增 subcommand、alias、旧入口兼容路径或公共 JSON 输出。

## Acceptance Criteria

- [ ] 多个未缓存 curl assets 可同时执行，观测到的最大活动 job 数不超过 `2`。
- [ ] 默认终端不再出现 curl 的 `% Total % Received ...` 表格。
- [ ] TTY 下已知大小资产显示实时百分比/字节/速度/ETA；无法确定总大小时仍持续显示已下载字节和速度。
- [ ] TTY 并发时总体进度和单资产进度不会互相覆盖；完成、失败后 renderer 必定停止并恢复终端状态。
- [ ] 非 TTY 输出为确定性的生命周期行，无 ANSI 光标控制和周期性日志洪泛。
- [ ] cache hit 不调用 downloader；缓存项、成功下载项和失败项均产生正确事件及最终 `PrefetchResult`。
- [ ] checksum mismatch、空文件、curl 非零退出、timeout 均不会生成 final cache entry，且临时文件被清理。
- [ ] Node checksum/archive pair 校验和 `ready | cached | degraded | blocked` 分类保持现有语义。
- [ ] 下载失败时 aggressive/conservative 两条流程均在资产门禁停止，测试证明 backup/mutation 未执行。
- [ ] npm/Corepack/Bun/proto consumer 没有被加入并发下载池。
- [ ] 单元测试覆盖并发上限、乱序完成、未知总大小、cache hit、失败聚合、脱敏和 TTY/非 TTY renderer。
- [ ] `pnpm typecheck`、`pnpm lint:fix`、`pnpm test:run`、`pnpm build`、`git diff --check`、CLI help/version 与 Docker E2E 全部通过。
- [ ] 构建仍只有一个可执行 bundle，发布包运行时 `dependencies` 保持为空。

## Out of Scope

- 并行执行 package consumer staging、proto toolchain 安装或 transaction mutation。
- 暴露 `--concurrency`、`--json` 或新的根命令入口。
- 用 Listr2 替换现有 `ExecutionPlan`、consola 或 `@clack/prompts` 生命周期。
- 为所有非下载子进程统一重写 `run()`。
- 本 task 内更新版本、提交或 publish；这些动作需要后续明确授权。

## Planning Decisions

- 默认下载并发为 `2`，优先保护用户代理链路；后续有数据再考虑调整或开放配置。
- 下载引擎与终端 renderer 分离：引擎只发 typed events，renderer 负责 TTY/非 TTY 表现。
- 不解析 curl 默认 progress meter；通过 partial 文件大小和响应 header 计算可用指标。
- 当前没有阻塞规划的开放产品问题。

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
