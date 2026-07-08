# Logging Guidelines

> How logging and terminal output work in this CLI tool.

---

## Overview

CLI output uses three complementary libraries:

| Library       | Purpose                              |
| ------------- | ------------------------------------ |
| `consola`     | Structured log levels (info/success/warn/error) |
| `picocolors`  | Terminal text coloring               |
| `@clack/prompts` | UI banners (intro/outro/cancel) + confirm prompts |

Reference: `src/lib/confirm.ts:1-6`, `src/commands/*.ts`

---

## Log Levels (consola)

| Level         | When to use                              | Example                              |
| ------------- | ---------------------------------------- | ------------------------------------ |
| `consola.info`    | Informational progress messages      | `consola.info('Installing bun via official script')` |
| `consola.success` | Task completed successfully          | `consola.success(pc.green('bun installed successfully'))` |
| `consola.warn`    | Non-fatal warnings                   | `consola.warn('Failed to clean nvm lines from ...')` |
| `consola.error`   | Failures before exit                 | `consola.error(pc.red('bun not installed...'))` |

### Verbose mode (`--verbose` / `-v`)

When `ctx.verbose` is true, `run()` prints the full command being executed:

Reference: `src/lib/run.ts:40-42`

```typescript
if (opts.verbose)
  consola.info(`$ ${cmd} ${args.join(' ')}`)
```

Example output:
```
ℹ Installing bun via official script: https://bun.sh/install
ℹ $ bash -c curl -fsSL https://bun.sh/install | bash
```

---

## Terminal Coloring (picocolors)

Use `picocolors` (imported as `pc`) for emphasis. Nest modifiers for compound styles.

Reference: `src/commands/bun.ts:32, 69`

```typescript
// Detection status
consola.info(`bun: ${result.exists ? `detected via ${result.method}` : 'not found'}, acceptable: ${acceptable}`)

// Success — green
consola.success(pc.green('bun installed successfully'))

// Info — cyan (PATH config hints)
consola.info(pc.cyan('Shell PATH configured. Restart terminal or source rcfile.'))

// Error — red
consola.error(pc.red('bun not installed. Run \'nlab-node-env-init bun\' first.'))
```

### Color usage rules

| Intent          | Color         |
| --------------- | ------------- |
| Success / done  | `pc.green()`  |
| Highlight value / hint | `pc.cyan()`   |
| Warning         | `pc.yellow()` |
| Error           | `pc.red()`    |

- Use color **sparingly** — one highlighted value per line, not whole sentences.
- Always pass strings through `String()` when interpolating possibly-non-string values.

---

## Failure Summary Output

At subcommand end, `FailureList.printSummary()` prints a structured table of all failures.

Reference: `src/lib/failure.ts:25-35`

| Outcome | Output |
|---------|--------|
| No failures | `pc.green('全部成功')` or equivalent success line |
| Non-critical only | Table with warnings, `pc.yellow()` labels |
| Has critical | Table with `pc.red()` labels for critical rows |

---

## Prompt UI (@clack/prompts)

| Function     | Purpose                         |
| ------------ | ------------------------------- |
| `p.confirm()`| Yes/no prompt (wrapped by `confirmOrYes`) |
| `p.cancel()` | Cancel banner (user aborted)    |

### Confirm flow pattern

```
confirmOrYes(message, ctx)
  → ctx.yes=true: consola.info("Auto-confirmed (--yes): ...") → return true
  → else: p.confirm() → p.isCancel() → p.cancel() + exit 0
  → return boolean
```

Reference: `src/lib/confirm.ts:7-21`

---

## Forbidden Patterns

- Do not use `console.log` — use `consola` for leveled, consistent output.
- Do not over-color — makes terminal unreadable.
- Do not print raw `undefined` / objects — coerce with `String()` or `JSON.stringify()`.
- Do not print failure details mid-flow — accumulate in `FailureList`, print summary at end.
