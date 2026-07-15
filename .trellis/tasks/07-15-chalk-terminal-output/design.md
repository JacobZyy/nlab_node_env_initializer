# Design: Chalk 终端输出与 Vite+ 子阶段进度

## Boundaries

- 新建 `src/lib/terminal-theme.ts`，集中定义 Chalk 语义主题及可注入 factory。
- `src/lib/output.ts` 和 `src/lib/network/report.ts` 继续做纯字符串格式化，允许测试传入强制有色/无色主题。
- `src/app.ts` 继续拥有 Consola、Clack 和 plan execution 的组合边界。
- `ExecutionContext` 新增可选 `onStepProgress(stepId, message)`；domain runtime 可报告真实子阶段，transaction 顺序与 journal 不变。
- `src/lib/managers/vite-plus.ts` 通过可选 callback 报告 Vite+ 操作阶段，不依赖 UI 库。

## Semantic Theme

默认语义：

- `heading`: bold cyan
- `accent`: cyan
- `muted`: dim
- `success`: green
- `warning`: yellow
- `error`: red
- `danger`: bold red
- `command`: cyan + dim
- `path`: cyan
- `value`: bold

Theme factory 接收 Chalk instance。生产环境使用 Chalk 自动检测；单测使用 `new Chalk({ level: 0 | 1 })`，不依赖真实 TTY。

颜色不承担唯一语义。`完成`、`失败`、`回滚`、`blocked` 等文本继续保留。

## Output Flow

```text
domain formatter + semantic theme
  -> Consola level/output channel
  -> terminal

Vite+ manager operation
  -> optional progress callback
  -> runtime binds plan step id
  -> ExecutionContext.onStepProgress
  -> active installer spinner.message() or deterministic progress line
```

## Vite+ Progress Contract

### install-vite-plus

1. 检查 canonical Vite+ 是否可复用。
2. 可复用时显示版本并跳过安装。
3. 不可复用时显示下载 installer。
4. 显示运行 upstream installer。
5. 显示验证 Vite+ CLI。

TTY installer 复用现有 timer spinner，阶段切换调用 `message()`。非 TTY 输出 `进度：...`。

### bootstrap-vite-plus-defaults

1. 显示 `vp env setup --env-only` 正在设置 default Node。
2. 显示 default Node 验证。
3. 显示 `vp install -g pnpm nrm`。
4. 显示 pnpm/nrm 版本验证。
5. 显示 zz/taobao nrm source 配置与验证。

这些命令当前部分使用继承 stdio。本任务在命令前给出父级阶段标签，不改 upstream 输出和失败内容。

## Before / After Contract

原输出：

- 主计划、snapshot、network 和总结视觉层级不一致。
- `picocolors` 只对少数 verbose/failure/download 文案着色。
- Vite+ installer 长时间停留在一条泛化 spinner。
- default environment setup 只有 step 级开始/完成，`Setting up` 对象不清楚。

优化后：

- 全 CLI 使用同一语义主题；无色文本保持等价。
- Vite+ 长操作显示真实子阶段，不伪造百分比。
- installer TTY 只更新同一 spinner；非 TTY 保持可审计文本行。

## Compatibility

- 不改变 plan steps、phase、step id、journal schema、rollback candidate 或 exit code。
- `onStepProgress` 可选；没有 reporter 时 runtime 行为与结果不变。
- 不改变 manager runner 同步/异步选择，不改变 stdout/stderr capture/stream 选项。
- Chalk 和其他运行时库一样放 `devDependencies`，由 tsdown 全量 bundle。

## Risks and Rollback

- ANSI 进入纯文本测试：通过注入 level 0 theme 保持稳定断言，并单独测试 level 1。
- Spinner 与同步子进程冲突：只对现有异步 installer 更新 spinner；default setup 使用静态进度行。
- Consola 自带颜色与 Chalk 嵌套：仅样式化消息正文，保留 Consola level prefix。
- 进度回调异常不得影响安装；reporter 只由本地 UI 实现，不执行业务 mutation。
