# Logging Guidelines

## Scenario: Interactive execution lifecycle

### 1. Scope / Trigger

Applies whenever a plan, transaction step, rollback, cleanup, or final outcome is shown in the terminal. Internal domain objects must not leak as raw JSON into the default human interface.

### 2. Signatures

```typescript
createTerminalTheme(colors: ChalkInstance): TerminalTheme
formatEnvironmentSnapshot(snapshot, theme?, { verbose? }?): string[]
formatNetworkProbeReport(report, theme?): string
formatConservativePreview(preview, plan, theme?): string
formatAggressivePreview(preview, plan, theme?): string
formatStepStarted(description, theme?): string
formatStepProgress(description, theme?): string
formatStepCompleted(description, result, theme?): string
formatStepFailed(description, error, theme?): string
formatRollback(description, result?, theme?): string
formatExecutionSummary(input, theme?): string
runAsync(cmd, args, opts): Promise<RunResult>
installVitePlusDefault({ ..., onProgress? }): Promise<VitePlusInspection>
bootstrapVitePlusDefaults({ ..., onProgress? }): VitePlusBootstrapVersions
```

`ExecutionContext` exposes optional `onStepStarted`, `onStepProgress(stepId, message)`, `onStepCompleted`, `onStepFailed`, `onRollbackStarted`, `onRollbackCompleted`, and `onGlobalPackageResult` lifecycle callbacks.

### 3. Contracts

- `PlanStep.description` is the single user-visible step label; `id` remains the journal identifier.
- Build the complete plan and render its preview before confirmation.
- Do not write the execution journal or run a step until confirmation succeeds.
- `--yes` skips only the prompt; it does not hide the preview.
- Default terminal output is human-readable. Structured state remains in the journal; no public `--json` mode exists.
- `src/lib/terminal-theme.ts` is the only semantic color definition. Formatters select `heading`, `accent`, `muted`, `success`, `warning`, `error`, `danger`, `command`, `path`, or `value`; feature modules do not introduce local RGB/hex palettes.
- Color is supplementary: labels such as `开始`, `进度`, `完成`, `失败`, and `回滚` remain in visible text. Chalk terminal detection controls ANSI output; do not add public color flags.
- Pure formatters accept an optional `TerminalTheme`. Production uses the detected stdout/stderr theme; tests inject `new Chalk({ level: 0 | 1 })`.
- In a TTY, `install-vite-plus` owns one elapsed-time spinner with the message `正在准备 Vite+（必要时下载并安装）`. The upstream installer runs asynchronously with captured output so the renderer keeps ticking and child output cannot corrupt it.
- `install-vite-plus` reports, in real operation order: canonical reuse check; reuse result or installer download; upstream installer execution; CLI verification. The active TTY spinner updates through `message()` instead of printing extra lines.
- `bootstrap-vite-plus-defaults` reports: `vp env setup --env-only`; default Node verification; `vp install -g pnpm`; pnpm verification. The later global-migration step installs required nrm through the same one-package Vite+ channel, then verifies its exact/default version and zz/taobao sources before ordinary packages.
- Every global package attempt writes one structured journal result immediately. Default terminal output maps `installed`, `failed`, and `not-attempted` to Chinese actions; internal reason codes and child-output JSON never leak.
- Only a committed install may be labeled “由 Vite+ 提供”. If a later reversible step fails, the report says the install step succeeded but the overall transaction was rolled back; incomplete rollback is reported as provider-uncertain.
- Existing valid Vite+ reuse stops the same spinner normally. Installer failure stops it as error before rollback output; only the sanitized decisive child error is surfaced.
- Non-TTY execution and steps without an active spinner emit deterministic `进度：...` lines. Progress reports real stages only; never synthesize percentages for unknown work.
- Progress callbacks are presentation-only and optional. Omitting `onStepProgress` must not change commands, environment, mutation order, journal state, rollback, or result values.

### 4. Validation & Error Matrix

| Condition | Output |
|---|---|
| user rejects confirmation | exit 0; no journal or mutation |
| step succeeds | completed description plus optional result message |
| step fails | failed description and error, followed by rollback progress |
| colors are unsupported or Chalk level is `0` | identical visible content without ANSI control sequences |
| a progress reporter is absent | operation executes normally without progress events |
| Vite+ installer is silent for downloads/dependency setup | parent elapsed spinner continues until inspect succeeds or installer fails |
| Vite+ sub-operation fails | the last reported stage identifies the attempted operation; owning plan step reports failure and rollback |
| rollback result fails | explicit manual-check warning |
| cleanup target fails after verified cutover | partial failure with exact completed/failed cleanup results and exit `1` |
| complete success | completed count, journal path, backup path |

### 5. Good / Base / Bad Cases

- Good: aggressive preview explains npm/Corepack ownership, Vite+ pnpm bootstrap, required nrm exact/default behavior, FNM launcher/data cleanup, success-only Bun cleanup, retained PNPM_HOME and `.proto`, project symlink action, and manual findings.
- Good: a long-running Vite+ install updates one spinner from download to installer execution to CLI verification.
- Base: conservative preview lists manager, five Node/pnpm pairs, providers, default, assets, and ordered steps; non-TTY execution prints the same stage labels as stable lines.
- Bad: `consola.log(JSON.stringify({ preview, outcome }, null, 2))` exposes internal payloads and makes authorization unreadable.
- Bad: a generic `Setting up...` message or fabricated percentage hides which Vite+ operation is active.

### 6. Tests Required

- Theme and formatter unit tests force Chalk levels `0` and `1`; assert ANSI absence/presence and equal text after `stripVTControlCharacters`.
- Formatter unit tests assert snapshot order/version normalization/verbose integrity, network state, mode, conservative nrm provider, upstream-default Vite+ policy, destructive impact, Chinese package actions, reference actions, PNPM_HOME, progress, per-source cleanup fates, partial and failure summaries.
- Transaction tests assert start -> progress -> complete/fail -> rollback event order and optional progress compatibility.
- Async runner tests assert timer callbacks advance while the installer child is alive; Vite+ manager/runtime tests assert captured installer execution, sanitized failure detail, and exact sub-stage order.
- Docker E2E asserts the displayed ordered plan and per-step completion while preserving existing idempotence and zero-mutation checks.

### 7. Wrong vs Correct

Wrong:

```typescript
consola.log(JSON.stringify({ preview, outcome }, null, 2))
```

Correct:

```typescript
consola.log(formatAggressivePreview(preview, plan))
if (!await promptConfirm('确认执行以上计划？'))
  return 0
```

Wrong:

```typescript
spinner.start('正在安装 Vite+')
run('bash', [installer]) // spawnSync freezes spinner frames
spinner.stop('完成')
```

Correct:

```typescript
spinner.start('正在准备 Vite+（必要时下载并安装）')
const installed = await runAsync('bash', [installer], { stream: false })
spinner.stop('完成')
```

Wrong:

```typescript
consola.info(chalk.hex('#00ffff')('Setting up...'))
```

Correct:

```typescript
ctx.onStepProgress?.('bootstrap-vite-plus-defaults', '设置 Vite+ default Node（vp env setup --env-only）')
consola.info(formatStepProgress(message, terminalTheme))
```

- Use `consola` for progress, warnings, failures, and final reports; prompts own interactive UI.
- Print the environment snapshot and plan preview before authorization, then a per-step result and final complete/partial/failed status.
- `--verbose` may show commands and diagnostics but never raw proxy credentials, tokens, URL queries, or unredacted child environments.
- Distinguish `ready`, `cached`, `degraded`, and `blocked`; do not turn a curl-only success into a consumer success.
- Reports must identify unattempted version conflicts, manual/automatic reference actions, rollback conflicts, observed default versions, per-package install results, source-copy cleanup fates, and the fixed `.proto` retention notice.
- Keep command output actionable: name the failed operation and retry boundary without dumping secrets.
