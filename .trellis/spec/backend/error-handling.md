# Error Handling

> How errors are handled in this CLI tool.

---

## Overview

CLI error handling has two concerns:
1. **User cancellation** — graceful exit when user presses Ctrl+C or cancels a prompt.
2. **Operational errors** — file system failures, invalid input, missing prerequisites.

This tool uses `process.exit()` for CLI control flow and relies on `@clack/prompts` cancel detection for user-initiated exits.

---

## Cancel Handling Pattern

Every `@clack/prompts` interaction can be cancelled (Ctrl+C / Esc). Always check `p.isCancel()` immediately after each prompt and exit cleanly.

Reference: `src/index.ts:35-45`

```typescript
const projectName = args.name
  ?? await p.text({
    message: 'Project name?',
    placeholder: 'my-project',
    defaultValue: 'my-project',
  })

if (p.isCancel(projectName)) {
  p.cancel('Operation cancelled.')
  process.exit(0)
}
```

### Rules

- Check `p.isCancel()` after **every** prompt that returns a value.
- Call `p.cancel(message)` to print a clean cancel banner before exiting.
- Exit with code `0` for user-initiated cancel (not an error).
- Exit with non-zero code only for genuine failures.

---

## Error Types

No custom error classes currently. The tool is simple enough that errors surface as:

| Error source       | Pattern                                    |
| ------------------ | ------------------------------------------ |
| User cancel        | `p.isCancel()` → `p.cancel()` → exit 0     |
| Missing argument   | citty `required: true` auto-rejects        |
| File system        | Let native `Error` propagate (future)      |
| Unexpected         | Uncaught → Node default stack trace        |

---

## Future Patterns (when file operations are added)

When the tool starts writing files / running subprocesses, adopt:

```typescript
// Wrap fs operations, log with consola, exit non-zero on failure
try {
  await fs.mkdir(targetDir, { recursive: true })
} catch (err) {
  consola.error(`Failed to create directory: ${targetDir}`)
  process.exit(1)
}
```

### Rules

- Use `consola.error()` for user-facing error messages.
- Print actionable messages (what failed + what to do).
- Exit code `1` for operational errors.
- Do not swallow errors silently — always log or rethrow.

---

## Forbidden Patterns

- Do not exit with code `0` on operational errors (misleads shell pipelines).
- Do not ignore `p.isCancel()` — causes `undefined` to flow into logic.
- Do not use `try/catch` to swallow errors without logging.
