# Error Handling

> How errors are handled in this CLI tool.

---

## Overview

CLI error handling has three concerns:
1. **User cancellation** — graceful exit when user presses Ctrl+C or cancels a prompt.
2. **Operational errors** — install failures, missing prerequisites, shell write errors.
3. **Critical vs non-critical failures** — graded failure accumulation with end-of-run summary.

---

## Cancel Handling Pattern

Every `@clack/prompts` interaction can be cancelled (Ctrl+C / Esc). Always check `p.isCancel()` immediately after each prompt and exit cleanly.

Reference: `src/lib/confirm.ts:7-21`

```typescript
export async function confirmOrYes(message: string, ctx: CliContext): Promise<boolean> {
  if (ctx.yes) {
    consola.info(`Auto-confirmed (--yes): ${message}`)
    return true
  }
  const res = await p.confirm({ message })
  if (p.isCancel(res)) {
    p.cancel('Operation cancelled.')
    process.exit(0)
  }
  return res
}
```

### Rules

- Check `p.isCancel()` after **every** prompt that returns a value.
- Call `p.cancel(message)` to print a clean cancel banner before exiting.
- Exit with code `0` for user-initiated cancel (not an error).
- Exit with non-zero code only for genuine failures.

---

## Custom Error Class: RunError

Shell command failures throw `RunError` (custom `Error` subclass) with full context for debugging.

Reference: `src/lib/run.ts:10-26`

```typescript
export class RunError extends Error {
  cmd: string
  args: string[]
  stdout: string
  stderr: string
  exitCode: number
  constructor(cmd, args, stdout, stderr, exitCode) { ... }
}
```

- Thrown by `run()` on non-zero exit (unless `opts.allowFail` is set).
- Contains full command + args + captured output for actionable error messages.
- Callers catch and wrap into `FailureEntry` for the `FailureList`.

---

## Graded Failure Accumulation: FailureList

Subcommands accumulate failures and print a structured summary at the end. Two tiers:

Reference: `src/lib/failure.ts:5-40`, `src/commands/*.ts`

| Tier | Behavior | Example |
|------|----------|---------|
| `critical: true` | Abort subcommand immediately, return `ok: false` | bun install failed, fnm not found |
| `critical: false` | Log warning, continue, include in summary | Single nvm global package migration failed |

```typescript
failures.add({
  step: 'install bun',
  target: 'bun',
  error: err.message,
  critical: true,  // abort
})
failures.printSummary()  // table output: step/target/error/recoverCmd
```

### Rules

- `critical: true` → `return { ok: false, ... }` immediately (no further steps).
- `critical: false` → continue, let `FailureList.printSummary()` show it at end.
- `all` subcommand: critical failure in any tool aborts the entire chain.
- `hasCritical` property drives the final `ok` return value.

---

## Prerequisite Validation

Subcommands validate prerequisites before proceeding. Missing prereq = critical failure + actionable recover command.

Reference: `src/commands/corepack.ts:30-56`, `src/commands/nrm.ts:30-42`

```typescript
const nodeDetection = detectTool('node', 'binary')
if (!nodeDetection.exists) {
  failures.add({
    step: 'prereq node',
    target: 'node',
    error: 'node not found',
    recoverCmd: 'nlab-node-env-init fnm',  // actionable guidance
    critical: true,
  })
  failures.printSummary()
  return { ok: false, completed, failures: [...failures.entries] }
}
```

---

## Error Types Summary

| Error source       | Pattern                                    |
| ------------------ | ------------------------------------------ |
| User cancel        | `p.isCancel()` → `p.cancel()` → exit 0     |
| Shell command fail | `RunError` thrown by `run()` → caught → `FailureEntry` |
| Missing prereq     | `detectTool().exists === false` → critical `FailureEntry` + recoverCmd |
| Install script fail | `RunError` or binary-not-found → critical `FailureEntry` |
| Non-critical step  | `critical: false` `FailureEntry` → continue → summary |
| Unexpected         | Uncaught → Node default stack trace |

---

## Forbidden Patterns

- Do not exit with code `0` on operational errors (misleads shell pipelines).
- Do not ignore `p.isCancel()` — causes `undefined` to flow into logic.
- Do not use `try/catch` to swallow errors without logging or adding to `FailureList`.
- Do not continue after a critical failure — return immediately.
- Do not throw raw strings — use `Error` or `RunError` subclasses.
